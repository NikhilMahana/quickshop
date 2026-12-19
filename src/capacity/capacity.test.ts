import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { ReputationMetrics } from "../reputation/contracts.js";
import {
  FileCapacityStore,
  evaluateCapacity,
  toX401Authorization,
} from "./index.js";

const evidenceHash = `0x${"1".repeat(64)}`;

function reputation(overrides: Partial<ReputationMetrics> = {}): ReputationMetrics {
  return {
    agentId: 1810,
    uniqueCommerceEvents: 0,
    verifiedSettlementCount: 0,
    settledVolumeCents: 0,
    effectiveSpendCents: 0,
    verifiedAgentEarningsMicros: 0,
    verifiedUserCashbackMicros: 0,
    refundCount: 0,
    reversalCount: 0,
    declineCount: 0,
    reconciliationCount: 0,
    policyViolationCount: 0,
    uniqueCounterparties: 0,
    uniqueCategories: 0,
    settlementRateBasisPoints: 0,
    refundRateBasisPoints: 0,
    evidenceHash,
    ...overrides,
  };
}

function evaluate(
  metrics: ReputationMetrics,
  overrides: Record<string, unknown> = {},
) {
  return evaluateCapacity({
    version: "1.0",
    agentId: 1810,
    reputation: metrics,
    currentExposureCents: 0,
    userLimitCents: 100_000,
    policyLimitCents: 100_000,
    evaluatedAt: "2026-08-08T20:00:00.000Z",
    ttlSeconds: 900,
    ...overrides,
  });
}

describe("Phase 8 deterministic capacity", () => {
  it("assigns $100, $250, and $500 tiers", () => {
    assert.equal(evaluate(reputation()).authorizedCapacityCents, 10_000);
    assert.equal(
      evaluate(
        reputation({
          uniqueCommerceEvents: 1,
          verifiedSettlementCount: 1,
          settlementRateBasisPoints: 10_000,
        }),
      ).authorizedCapacityCents,
      25_000,
    );
    assert.equal(
      evaluate(
        reputation({
          uniqueCommerceEvents: 5,
          verifiedSettlementCount: 5,
          settlementRateBasisPoints: 10_000,
        }),
      ).authorizedCapacityCents,
      50_000,
    );
  });

  it("lets user and policy limits override reputation", () => {
    const metrics = reputation({
      uniqueCommerceEvents: 5,
      verifiedSettlementCount: 5,
      settlementRateBasisPoints: 10_000,
    });
    assert.equal(evaluate(metrics, { userLimitCents: 12_000 }).authorizedCapacityCents, 12_000);
    assert.equal(evaluate(metrics, { policyLimitCents: 8_000 }).authorizedCapacityCents, 8_000);
  });

  it("subtracts current exposure", () => {
    const result = evaluate(
      reputation({
        uniqueCommerceEvents: 1,
        verifiedSettlementCount: 1,
        settlementRateBasisPoints: 10_000,
      }),
      { currentExposureCents: 5_000 },
    );
    assert.equal(result.authorizedCapacityCents, 20_000);
    assert.ok(result.reasonCodes.includes("EXPOSURE_DEDUCTED"));
  });

  it("steps down for refunds and caps policy violations", () => {
    const refunded = evaluate(
      reputation({
        uniqueCommerceEvents: 5,
        verifiedSettlementCount: 5,
        refundCount: 1,
        settlementRateBasisPoints: 10_000,
      }),
    );
    assert.equal(refunded.tier, "ESTABLISHED");
    assert.equal(refunded.authorizedCapacityCents, 25_000);

    const violation = evaluate(
      reputation({
        uniqueCommerceEvents: 5,
        verifiedSettlementCount: 5,
        policyViolationCount: 1,
        settlementRateBasisPoints: 10_000,
      }),
    );
    assert.equal(violation.tier, "RESTRICTED");
    assert.equal(violation.authorizedCapacityCents, 10_000);
  });

  it("freezes unresolved reconciliation", () => {
    const result = evaluate(
      reputation({
        uniqueCommerceEvents: 5,
        verifiedSettlementCount: 5,
        reconciliationCount: 1,
        settlementRateBasisPoints: 10_000,
      }),
    );
    assert.equal(result.tier, "FROZEN");
    assert.equal(result.decision, "DENY");
    assert.equal(result.authorizedCapacityCents, 0);
  });

  it("denies requests above per-transaction authority", () => {
    const result = evaluate(reputation(), { requestedAmountCents: 10_001 });
    assert.equal(result.decision, "DENY");
    assert.ok(result.reasonCodes.includes("REQUEST_EXCEEDS_CAPACITY"));
  });

  it("creates an expiring deterministic x401 envelope", () => {
    const result = evaluate(reputation());
    assert.equal(result.validUntil, "2026-08-08T20:15:00.000Z");
    assert.match(result.evidenceHash, /^0x[0-9a-f]{64}$/);
    assert.deepEqual(toX401Authorization(result), {
      version: "1.0",
      agentId: 1810,
      decision: "ALLOW",
      authorizedCapacityCents: 10_000,
      perTransactionLimitCents: 10_000,
      validUntil: "2026-08-08T20:15:00.000Z",
      evidenceHash: result.evidenceHash,
    });
  });
});

describe("Phase 8 capacity store", () => {
  it("persists evaluations idempotently with history", () => {
    const directory = mkdtempSync(join(tmpdir(), "midnightx402-capacity-"));
    const store = new FileCapacityStore(join(directory, "capacity.json"));
    const first = evaluate(reputation());
    store.put(first);
    store.put(first);
    const second = evaluate(
      reputation({
        uniqueCommerceEvents: 1,
        verifiedSettlementCount: 1,
        settlementRateBasisPoints: 10_000,
        evidenceHash: `0x${"2".repeat(64)}`,
      }),
      { evaluatedAt: "2026-08-08T21:00:00.000Z" },
    );
    store.put(second);
    assert.equal(store.get(1810)?.tier, "ESTABLISHED");
    assert.equal(store.history(1810).length, 2);
  });
});