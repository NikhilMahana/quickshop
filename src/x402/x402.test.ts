import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { verifyTypedData } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { MONAD_TESTNET_USDC } from "../wallets/chains.js";
import {
  assertX402Guardrails,
  buildPaymentRequiredChallenge,
  centsToUsdcMicros,
  createLocalX402Facilitator,
  signX402CheckoutPayment,
} from "./index.js";

const buyerKey = generatePrivateKey();
const buyer = privateKeyToAccount(buyerKey);
const MERCHANT = "0x9997E385078F995E03db9F615035DfBf9192315f" as const;

describe("x402 v2 exact guardrails & HTTP 402 settlement", () => {
  it("enforces exact integer budget ceiling without 1.2x virtual card padding", () => {
    const ok = assertX402Guardrails({
      amountCents: 10_000,
      hardCeilingCents: 10_000,
      authorizedCapacityCents: 25_000,
      merchantCategoryCode: "5732",
      allowedMccs: ["5732"],
      expiresAt: "2026-12-31T00:00:00.000Z",
      now: "2026-12-18T00:00:00.000Z",
      nonce: "0xabc",
    });
    assert.equal(ok.ok, true);
    if (ok.ok) {
      assert.equal(ok.amountMicros, 100_000_000);
      assert.equal(ok.exactCeilingEnforced, true);
    }

    const overBudget = assertX402Guardrails({
      amountCents: 10_001,
      hardCeilingCents: 10_000,
      authorizedCapacityCents: 25_000,
      merchantCategoryCode: "5732",
      allowedMccs: ["5732"],
      expiresAt: "2026-12-31T00:00:00.000Z",
      now: "2026-12-18T00:00:00.000Z",
      nonce: "0xdef",
    });
    assert.equal(overBudget.ok, false);
    if (!overBudget.ok) assert.equal(overBudget.code, "EXCEEDS_HARD_BUDGET");
  });

  it("blocks disallowed MCC, expired policy, capacity overflow, and nonce replays", () => {
    const base = {
      amountCents: 5_000,
      hardCeilingCents: 10_000,
      authorizedCapacityCents: 10_000,
      merchantCategoryCode: "5732",
      allowedMccs: ["5732"],
      expiresAt: "2026-12-31T00:00:00.000Z",
      now: "2026-12-18T00:00:00.000Z",
      nonce: "0x111",
    };
    assert.equal(assertX402Guardrails({ ...base, merchantCategoryCode: "7995" }).ok, false);
    assert.equal(assertX402Guardrails({ ...base, now: "2027-01-01T00:00:00.000Z" }).ok, false);
    assert.equal(assertX402Guardrails({ ...base, authorizedCapacityCents: 4_000 }).ok, false);
    assert.equal(assertX402Guardrails({ ...base, usedNonces: new Set(["0x111"]) }).ok, false);
  });

  it("builds a valid HTTP 402 challenge, signs EIP-3009 USDC, and settles idempotently", async () => {
    const now = new Date("2026-12-18T12:00:00.000Z");
    const { challenge, headerValue } = buildPaymentRequiredChallenge({
      orderId: "ord-1",
      title: "Student Laptop",
      priceCents: 9_000,
      hardCeilingCents: 10_000,
      merchantAddress: MERCHANT,
      merchantCategoryCode: "5732",
      cashbackMicros: centsToUsdcMicros(90),
      agentShareMicros: centsToUsdcMicros(60),
    });
    assert.equal(challenge.x402Version, 2);
    assert.equal(challenge.error, "PAYMENT_REQUIRED");
    const decoded = JSON.parse(Buffer.from(headerValue, "base64").toString("utf8"));
    assert.equal(decoded.accepts[0].amount, "90000000");

    const signed = await signX402CheckoutPayment({ challenge, buyerPrivateKey: buyerKey, now });
    const auth = signed.paymentHeader.payload.authorization;
    const validSig = await verifyTypedData({
      address: buyer.address,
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
        from: auth.from,
        to: auth.to,
        value: BigInt(auth.value),
        validAfter: BigInt(auth.validAfter),
        validBefore: BigInt(auth.validBefore),
        nonce: auth.nonce,
      },
      signature: signed.paymentHeader.payload.signature,
    });
    assert.equal(validSig, true);

    const facilitator = createLocalX402Facilitator(() => now);
    const s1 = await facilitator.settle(signed.paymentHeader);
    const s2 = await facilitator.settle(signed.paymentHeader);
    assert.equal(s1.success, true);
    assert.equal(s2.transactionHash, s1.transactionHash);
  });
});
