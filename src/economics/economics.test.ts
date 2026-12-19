import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { verifyTypedData, type Address } from "viem";
import {
  FileIncentiveClaimStore,
  InMemoryIncentiveClaimStore,
  processIncentiveClaim,
  resolveMerchantBinding,
  settledClaimPaymentEvidence,
  signExactPayment,
  type IncentiveClaimInput,
  type MerchantBinding,
  type X402Facilitator,
} from "./index.js";
import { MONAD_TESTNET_USDC } from "../wallets/chains.js";

const hash = (character: string) => `0x${character.repeat(64)}`;
const merchantPrivateKey = generatePrivateKey();
const merchantAccount = privateKeyToAccount(merchantPrivateKey);
const merchant: MerchantBinding = {
  role: "merchant1",
  address: merchantAccount.address,
  merchantKey: "fixture merchant",
};

const input: IncentiveClaimInput = {
  version: "1.0",
  commerceEventId: "commerce-event-1",
  agentId: 1810,
  agentAddress: "0x74882c29b00c0b427D2f901adA897DcCa850b219",
  intentHash: hash("1"),
  offerHash: hash("2"),
  policyBundleHash: hash("3"),
  productId: "shopify-product-1",
  merchantName: "Fixture Merchant",
  priceCents: 10_000,
  incentiveAmountMicros: 1_000_000,
  cashbackBasisPoints: 6_000,
  checkoutPaymentId: "x402-payment-1",
  checkoutPaymentRefHash: hash("4"),
  createdAt: "2026-08-08T20:00:00.000Z",
  validitySeconds: 900,
};

function facilitator(overrides: Partial<X402Facilitator> = {}): X402Facilitator {
  return {
    verify: async () => ({ isValid: true }),
    settle: async () => ({ success: true, transactionHash: hash("9") }),
    ...overrides,
  };
}

describe("Phase 5 merchant mapping and x402", () => {
  it("maps a Shopify merchant deterministically to a public Wm wallet", () => {
    const first = resolveMerchantBinding({ merchantName: "Shopify Merchant" });
    const second = resolveMerchantBinding({ merchantName: "Shopify Merchant" });
    assert.deepEqual(second, first);
    assert.match(first.role, /^merchant[1-4]$/);
    assert.match(first.address, /^0x[0-9a-fA-F]{40}$/);
  });

  it("creates a valid x402 v2 exact ERC-3009 signature", async () => {
    const { request, authorizationHash } = await signExactPayment({
      input,
      merchant,
      privateKey: merchantPrivateKey,
    });
    const authorization = request.payload.authorization;
    const valid = await verifyTypedData({
      address: merchantAccount.address,
      domain: {
        name: "USDC",
        version: "2",
        chainId: 10143n,
        verifyingContract: MONAD_TESTNET_USDC,
      },
      types: {
        TransferWithAuthorization: [
          { name: "from", type: "address" },
          { name: "to", type: "address" },
          { name: "value", type: "uint256" },
          { name: "validAfter", type: "uint256" },
          { name: "validBefore", type: "uint256" },
          { name: "nonce", type: "bytes32" },
        ],
      },
      primaryType: "TransferWithAuthorization",
      message: {
        from: merchantAccount.address,
        to: input.agentAddress as Address,
        value: BigInt(input.incentiveAmountMicros),
        validAfter: BigInt(authorization.validAfter),
        validBefore: BigInt(authorization.validBefore),
        nonce: authorization.nonce as `0x${string}`,
      },
      signature: request.payload.signature as `0x${string}`,
    });
    assert.equal(valid, true);
    assert.equal(request.x402Version, 2);
    assert.equal(request.accepted.network, "eip155:10143");
    assert.equal(request.accepted.amount, "1000000");
    assert.match(authorizationHash, /^0x[0-9a-f]{64}$/);
  });
});

describe("Phase 5 settlement-gated incentive claims", () => {
  it("does not sign or settle before x402 checkout settlement confirms", async () => {
    let keyReads = 0;
    let facilitatorCalls = 0;
    const result = await processIncentiveClaim(input, {
      verifyCheckoutSettlement: async () => ({ status: "PENDING" }),
      merchantPrivateKey: () => {
        keyReads++;
        return merchantPrivateKey;
      },
      facilitator: facilitator({
        verify: async () => {
          facilitatorCalls++;
          return { isValid: true };
        },
      }),
      store: new InMemoryIncentiveClaimStore(),
      resolveMerchant: () => merchant,
    });
    assert.equal(result.status, "CREATED");
    assert.equal(keyReads, 0);
    assert.equal(facilitatorCalls, 0);
  });

  it("verifies, settles, and suppresses duplicate claims", async () => {
    let verifyCalls = 0;
    let settleCalls = 0;
    const store = new InMemoryIncentiveClaimStore();
    const dependencies = {
      verifyCheckoutSettlement: async () => ({
        status: "CONFIRMED" as const,
        reference: "x402:settled:1",
      }),
      merchantPrivateKey: () => merchantPrivateKey,
      facilitator: facilitator({
        verify: async () => {
          verifyCalls++;
          return { isValid: true };
        },
        settle: async () => {
          settleCalls++;
          return { success: true, transactionHash: hash("9") };
        },
      }),
      store,
      resolveMerchant: () => merchant,
      now: () => "2026-08-08T20:01:00.000Z",
    };
    const settled = await processIncentiveClaim(input, dependencies);
    const replay = await processIncentiveClaim(input, dependencies);
    assert.equal(settled.status, "PAYMENT_SETTLED");
    assert.equal(replay.paymentTransactionHash, hash("9"));
    assert.equal(verifyCalls, 1);
    assert.equal(settleCalls, 1);
    assert.deepEqual(settledClaimPaymentEvidence(settled), {
      selectedMerchantAddress: merchant.address,
      monadIncentiveTxHash: hash("9"),
      grossIncentiveMicros: 1_000_000,
      cashbackMicros: 600_000,
      agentShareMicros: 400_000,
    });
  });

  it("fails closed when facilitator verification fails", async () => {
    const result = await processIncentiveClaim(input, {
      verifyCheckoutSettlement: async () => ({ status: "CONFIRMED", reference: "x402:1" }),
      merchantPrivateKey: () => merchantPrivateKey,
      facilitator: facilitator({
        verify: async () => ({ isValid: false, detail: "invalid payment" }),
      }),
      store: new InMemoryIncentiveClaimStore(),
      resolveMerchant: () => merchant,
    });
    assert.equal(result.status, "FAILED");
    assert.equal(result.failureCode, "X402_VERIFICATION_FAILED");
  });

  it("rejects reusing a commerce event for another x402 checkout payment", async () => {
    const store = new InMemoryIncentiveClaimStore();
    const dependencies = {
      verifyCheckoutSettlement: async () => ({ status: "PENDING" as const }),
      merchantPrivateKey: () => merchantPrivateKey,
      facilitator: facilitator(),
      store,
      resolveMerchant: () => merchant,
    };
    await processIncentiveClaim(input, dependencies);
    await assert.rejects(
      processIncentiveClaim(
        { ...input, checkoutPaymentId: "another-x402-payment" },
        dependencies,
      ),
    );
  });

  it("persists claim state atomically", async () => {
    const directory = mkdtempSync(join(tmpdir(), "quickshop-economics-"));
    const filePath = join(directory, "claims.json");
    const store = new FileIncentiveClaimStore(filePath);
    await processIncentiveClaim(input, {
      verifyCheckoutSettlement: async () => ({ status: "PENDING" }),
      merchantPrivateKey: () => merchantPrivateKey,
      facilitator: facilitator(),
      store,
      resolveMerchant: () => merchant,
    });
    assert.equal((await new FileIncentiveClaimStore(filePath).get(input.commerceEventId))?.status, "CREATED");
  });
});