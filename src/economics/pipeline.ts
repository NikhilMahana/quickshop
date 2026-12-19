import type { Hex } from "viem";
import { incentiveClaimInputSchema, incentiveClaimRecordSchema } from "./contracts.js";
import type {
  CheckoutSettlementEvidence,
  IncentiveClaimRecord,
  IncentiveClaimStore,
  X402Facilitator,
} from "./contracts.js";
import { resolveMerchantBinding } from "./merchant.js";
import { signExactPayment } from "./x402.js";

export async function processIncentiveClaim(
  inputRaw: unknown,
  dependencies: {
    verifyCheckoutSettlement(paymentId: string): Promise<CheckoutSettlementEvidence>;
    merchantPrivateKey(role: string): Hex;
    facilitator: X402Facilitator;
    store: IncentiveClaimStore;
    resolveMerchant?: typeof resolveMerchantBinding;
    now?: () => string;
  },
): Promise<IncentiveClaimRecord> {
  const input = incentiveClaimInputSchema.parse(inputRaw);
  const merchant = (dependencies.resolveMerchant ?? resolveMerchantBinding)(input);
  const now = dependencies.now ?? (() => new Date().toISOString());
  let record = await dependencies.store.get(input.commerceEventId);
  if (record) {
    if (record.input.checkoutPaymentId !== input.checkoutPaymentId) {
      throw new Error("Commerce event is already bound to another x402 checkout payment");
    }
    if (record.status === "PAYMENT_SETTLED" || record.status === "FAILED") return record;
  } else {
    record = incentiveClaimRecordSchema.parse({
      input,
      merchant,
      status: "CREATED",
      updatedAt: now(),
    });
    await dependencies.store.put(record);
  }

  const persist = async (patch: Partial<IncentiveClaimRecord>) => {
    record = incentiveClaimRecordSchema.parse({ ...record, ...patch, updatedAt: now() });
    await dependencies.store.put(record);
  };

  if (record.status === "CREATED") {
    const settlement = await dependencies.verifyCheckoutSettlement(input.checkoutPaymentId);
    if (settlement.status === "PENDING") return record;
    if (settlement.status === "FAILED") {
      await persist({
        status: "FAILED",
        failureCode: "CHECKOUT_SETTLEMENT_INVALID",
        detail: settlement.detail ?? "x402 checkout settlement verification failed",
      });
      return record;
    }
    await persist({
      status: "SETTLEMENT_VERIFIED",
      checkoutSettlementReference: settlement.reference,
    });
  }

  const signed = await signExactPayment({
    input,
    merchant,
    privateKey: dependencies.merchantPrivateKey(merchant.role),
  });
  if (record.status === "SETTLEMENT_VERIFIED") {
    await persist({
      status: "PAYMENT_SIGNED",
      paymentAuthorizationHash: signed.authorizationHash,
    });
  }
  if (record.status === "PAYMENT_SIGNED") {
    const verified = await dependencies.facilitator.verify(signed.request);
    if (!verified.isValid) {
      await persist({
        status: "FAILED",
        failureCode: "X402_VERIFICATION_FAILED",
        detail: verified.detail || "x402 verification failed",
      });
      return record;
    }
    await persist({ status: "PAYMENT_VERIFIED" });
  }
  if (record.status === "PAYMENT_VERIFIED") {
    const settled = await dependencies.facilitator.settle(signed.request);
    if (!settled.success || !settled.transactionHash) {
      await persist({
        status: "FAILED",
        failureCode: "X402_SETTLEMENT_FAILED",
        detail: settled.detail || "x402 settlement failed",
      });
      return record;
    }
    await persist({
      status: "PAYMENT_SETTLED",
      paymentTransactionHash: settled.transactionHash,
    });
  }
  return record;
}
