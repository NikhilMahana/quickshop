import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { buildCommerceReceipt, transitionCommerceReceipt } from "../receipts/index.js";
import { evaluateCapacity } from "../capacity/index.js";
import type { ReputationMetrics } from "../reputation/contracts.js";
import { capacityRegistryPayload, receiptRegistryPayload } from "./index.js";

const hash = (character: string) => `0x${character.repeat(64)}`;

function receipt() {
  return buildCommerceReceipt({
    version: "1.0",
    commerceEventId: "commerce-event-phase9",
    agent: {
      agentId: 1810,
      walletAddress: "0x74882c29b00c0b427D2f901adA897DcCa850b219",
    },
    intentHash: hash("1"),
    offerHash: hash("2"),
    policyBundleHash: hash("3"),
    context: { category: "electronics", policyViolationCount: 0 },
    settlement: {
      rail: "x402",
      x402Version: 2,
      network: "eip155:10143",
      paymentId: "x402-phase9",
      paymentRefHash: hash("4"),
      outcome: "SETTLED",
      completionReason: "X402_SETTLEMENT",
    },
    purchaseAmountCents: 10_000,
    payment: {
      selectedMerchantAddress: "0x9997E385078F995E03db9F615035DfBf9192315f",
      monadIncentiveTxHash: hash("5"),
      grossIncentiveMicros: 1_000_000,
      cashbackMicros: 600_000,
      agentShareMicros: 400_000,
    },
    realizedCashbackMicros: 600_000,
    timestamp: "2026-08-08T20:00:00.000Z",
  });
}

function reputation(): ReputationMetrics {
  return {
    agentId: 1810,
    uniqueCommerceEvents: 1,
    verifiedSettlementCount: 1,
    settledVolumeCents: 10_000,
    effectiveSpendCents: 10_000,
    verifiedAgentEarningsMicros: 400_000,
    verifiedUserCashbackMicros: 600_000,
    refundCount: 0,
    reversalCount: 0,
    declineCount: 0,
    reconciliationCount: 0,
    policyViolationCount: 0,
    uniqueCounterparties: 1,
    uniqueCategories: 1,
    settlementRateBasisPoints: 10_000,
    refundRateBasisPoints: 0,
    evidenceHash: hash("6"),
  };
}

describe("Phase 9 registry artifacts", () => {
  it("exposes only the required receipt and capacity write surfaces", () => {
    const receiptArtifact = JSON.parse(
      readFileSync("artifacts/CommerceReceiptRegistry.json", "utf8"),
    ) as { abi: Array<{ type: string; name?: string }> };
    const capacityArtifact = JSON.parse(
      readFileSync("artifacts/AgentCapacityRegistry.json", "utf8"),
    ) as { abi: Array<{ type: string; name?: string }> };
    assert.ok(receiptArtifact.abi.some((item) => item.name === "recordReceipt"));
    assert.ok(receiptArtifact.abi.some((item) => item.name === "ReceiptRecorded"));
    assert.ok(capacityArtifact.abi.some((item) => item.name === "setCapacity"));
    assert.ok(capacityArtifact.abi.some((item) => item.name === "CapacityUpdated"));
  });
});

describe("Phase 9 application payloads", () => {
  it("maps receipt revisions to append-only registry arguments", () => {
    const first = receipt();
    const firstPayload = receiptRegistryPayload(first);
    assert.equal(firstPayload.agentId, 1810n);
    assert.equal(firstPayload.revision, 1n);
    assert.equal(firstPayload.previousReceiptHash, hash("0"));
    assert.equal(firstPayload.outcome, 2);

    const refunded = transitionCommerceReceipt(first, {
      outcome: "REFUNDED",
      paymentRefHash: hash("7"),
      completionReason: "REFUND",
      timestamp: "2026-08-08T21:00:00.000Z",
    });
    const nextPayload = receiptRegistryPayload(refunded);
    assert.equal(nextPayload.revision, 2n);
    assert.equal(nextPayload.previousReceiptHash, first.receiptHash);
    assert.equal(nextPayload.outcome, 5);
  });

  it("maps bounded capacity and expiration to registry arguments", () => {
    const evaluation = evaluateCapacity({
      version: "1.0",
      agentId: 1810,
      reputation: reputation(),
      currentExposureCents: 5_000,
      userLimitCents: 20_000,
      policyLimitCents: 25_000,
      requestedAmountCents: 10_000,
      evaluatedAt: "2026-08-08T20:00:00.000Z",
      ttlSeconds: 900,
    });
    const payload = capacityRegistryPayload(evaluation, 1);
    assert.equal(payload.agentId, 1810n);
    assert.equal(payload.allowed, true);
    assert.equal(payload.authorizedCapacityCents, 15_000n);
    assert.equal(payload.perTransactionLimitCents, 15_000n);
    assert.equal(payload.validUntil, 1_786_220_100n);
    assert.equal(payload.evidenceHash, evaluation.evidenceHash);
  });
});