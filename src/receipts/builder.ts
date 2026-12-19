import {
  commerceReceiptSchema,
  receiptInputSchema,
  type CommerceReceipt,
  type ReceiptInput,
} from "./contracts.js";
import { hashReceipt } from "./hash.js";

export function buildCommerceReceipt(
  inputRaw: unknown,
  options: { revision?: number; previousReceiptHash?: string } = {},
): CommerceReceipt {
  const input: ReceiptInput = receiptInputSchema.parse(inputRaw);
  const effectiveSpendCents = ["DECLINED", "REVERSED", "REFUNDED"].includes(
    input.settlement.outcome,
  )
    ? 0
    : input.purchaseAmountCents;
  const cashbackCents = input.realizedCashbackMicros / 10_000;
  const netHumanCostCents = Math.max(0, effectiveSpendCents - cashbackCents);
  const payload = {
    ...input,
    revision: options.revision ?? 1,
    previousReceiptHash: options.previousReceiptHash,
    effectiveSpendCents,
    cashbackCents,
    netHumanCostCents,
  };

  return commerceReceiptSchema.parse({
    ...payload,
    receiptHash: hashReceipt(payload),
  });
}
