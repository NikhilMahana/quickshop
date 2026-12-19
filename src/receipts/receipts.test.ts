import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  FileReceiptStore,
  buildCommerceReceipt,
  canonicalReceiptJson,
  transitionCommerceReceipt,
} from "./index.js";

const hash = (character: string) => `0x${character.repeat(64)}`;

const settledInput = {
  version: "1.0" as const,
  commerceEventId: "commerce-event-1",
  agent: {
    agentId: 1810,
    walletAddress: "0x74882c29b00c0b427D2f901adA897DcCa850b219",
  },
  intentHash: hash("1"),
  offerHash: hash("2"),
  policyBundleHash: hash("3"),
  context: {
    category: "electronics",
    policyViolationCount: 0,
  },
  settlement: {
    rail: "x402" as const,
    x402Version: 2 as const,
    network: "eip155:10143" as const,
    paymentId: "x402-payment-1",
    paymentRefHash: hash("4"),
    authorizationNonce: hash("a"),
    outcome: "SETTLED" as const,
    completionReason: "X402_SETTLEMENT",
    facilitatorRef: "local-facilitator",
  },
  purchaseAmountCents: 142_000,
  payment: {
    selectedMerchantAddress: "0x9997E385078F995E03db9F615035DfBf9192315f",
    monadIncentiveTxHash: hash("5"),
    grossIncentiveMicros: 150_000_000,
    cashbackMicros: 90_000_000,
    agentShareMicros: 60_000_000,
    cashbackVaultAddress: "0x25195a6e7c8d6a112f03057c088e4f390adc3732",
    commerceAuthorizationTxHash: hash("6"),
    vaultSettlementTxHash: hash("7"),
    cashbackClaimTxHash: hash("8"),
  },
  realizedCashbackMicros: 90_000_000,
  timestamp: "2026-08-08T20:00:00.000Z",
};

describe("Phase 6 receipt builder", () => {
  it("derives cashback and Net Human Cost deterministically", () => {
    const receipt = buildCommerceReceipt(settledInput);
    assert.equal(receipt.revision, 1);
    assert.equal(receipt.effectiveSpendCents, 142_000);
    assert.equal(receipt.cashbackCents, 9_000);
    assert.equal(receipt.netHumanCostCents, 133_000);
    assert.match(receipt.receiptHash, /^0x[0-9a-f]{64}$/);
  });

  it("produces stable canonical JSON regardless of object key order", () => {
    assert.equal(
      canonicalReceiptJson({ z: 1, a: { y: 2, b: 3 } }),
      canonicalReceiptJson({ a: { b: 3, y: 2 }, z: 1 }),
    );
  });

  it("rejects unknown PII fields", () => {
    assert.throws(() =>
      buildCommerceReceipt({
        ...settledInput,
        userName: "must not be stored",
      }),
    );
  });

  it("rejects inconsistent incentive allocation", () => {
    assert.throws(() =>
      buildCommerceReceipt({
        ...settledInput,
        payment: { ...settledInput.payment, agentShareMicros: 59_000_000 },
      }),
    );
  });

  it("rejects realized cashback without payment evidence", () => {
    const { payment: _payment, ...withoutPayment } = settledInput;
    assert.throws(() => buildCommerceReceipt(withoutPayment));
  });

  it("rejects a settled receipt without completion reason", () => {
    assert.throws(() =>
      buildCommerceReceipt({
        ...settledInput,
        settlement: { ...settledInput.settlement, completionReason: undefined },
      }),
    );
  });
});

describe("Phase 6 receipt lifecycle", () => {
  it("chains refund revision and resets effective spend", () => {
    const settled = buildCommerceReceipt(settledInput);
    const refunded = transitionCommerceReceipt(settled, {
      outcome: "REFUNDED",
      paymentRefHash: hash("9"),
      completionReason: "REFUND",
      timestamp: "2026-08-08T21:00:00.000Z",
    });
    assert.equal(refunded.revision, 2);
    assert.equal(refunded.previousReceiptHash, settled.receiptHash);
    assert.equal(refunded.effectiveSpendCents, 0);
    assert.equal(refunded.netHumanCostCents, 0);
  });

  it("supports authorization reversal with zero effective spend", () => {
    const authorized = buildCommerceReceipt({
      ...settledInput,
      settlement: {
        ...settledInput.settlement,
        outcome: "AUTHORIZED",
        completionReason: undefined,
      },
      payment: undefined,
      realizedCashbackMicros: 0,
    });
    const reversed = transitionCommerceReceipt(authorized, {
      outcome: "REVERSED",
      paymentRefHash: hash("a"),
      completionReason: "REVERSAL",
      timestamp: "2026-08-08T20:30:00.000Z",
    });
    assert.equal(reversed.effectiveSpendCents, 0);
    assert.equal(reversed.netHumanCostCents, 0);
  });

  it("rejects invalid settled-to-declined transitions", () => {
    assert.throws(() =>
      transitionCommerceReceipt(buildCommerceReceipt(settledInput), {
        outcome: "DECLINED",
        paymentRefHash: hash("b"),
        timestamp: "2026-08-08T20:30:00.000Z",
      }),
    );
  });
});

describe("Phase 6 receipt store", () => {
  it("replays duplicate creation and transitions idempotently", () => {
    const directory = mkdtempSync(join(tmpdir(), "midnightx402-receipts-"));
    const store = new FileReceiptStore(join(directory, "receipts.json"));
    const first = store.create(settledInput);
    const replay = store.create(settledInput);
    assert.equal(replay.receiptHash, first.receiptHash);

    const transition = {
      outcome: "REFUNDED" as const,
      paymentRefHash: hash("c"),
      completionReason: "REFUND",
      timestamp: "2026-08-08T21:00:00.000Z",
    };
    const refunded = store.transition(settledInput.commerceEventId, transition);
    const refundReplay = store.transition(settledInput.commerceEventId, transition);
    assert.equal(refundReplay.receiptHash, refunded.receiptHash);
    assert.equal(store.history(settledInput.commerceEventId).length, 2);
  });

  it("rejects a conflicting duplicate commerce event", () => {
    const directory = mkdtempSync(join(tmpdir(), "midnightx402-receipts-"));
    const store = new FileReceiptStore(join(directory, "receipts.json"));
    store.create(settledInput);
    assert.throws(() =>
      store.create({ ...settledInput, purchaseAmountCents: 141_000 }),
    );
  });
});