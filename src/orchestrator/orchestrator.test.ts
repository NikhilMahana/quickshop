import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { ReputationMetrics } from "../reputation/contracts.js";
import type { UnsignedGuardrailDecision } from "../phases/phase2/schemas.js";
import {
  DecisionAuthenticator,
  FileOrchestratorStore,
  InMemoryOrchestratorStore,
  runCommerceOrchestrator,
  type OrchestratorDependencies,
} from "./index.js";

const hash = (character: string) => `0x${character.repeat(64)}`;
const providerSecrets = {
  "budget-provider": "budget-secret",
  "merchant-provider": "merchant-secret",
  "domain-provider": "domain-secret",
};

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
    evidenceHash: hash("6"),
    ...overrides,
  };
}

function input(overrides: Record<string, unknown> = {}) {
  return {
    version: "1.0",
    intent: {
      version: "1.0",
      intentId: "11111111-1111-4111-8111-111111111111",
      category: "electronics",
      description: "Laptop for school",
      quotedAmountCents: 9_000,
      hardBudgetCents: 10_000,
      merchantName: "Scholar Systems",
      merchantCategoryCode: "5732",
      expiresAt: "2026-08-08T21:00:00.000Z",
      requestedGuardrails: ["budget", "merchant-risk", "domain-policy"],
    },
    selectedOffer: {
      offerId: "offer-1",
      productId: "product-1",
      title: "Student Laptop",
      merchantName: "Scholar Systems",
      merchantAddress: "0x9997E385078F995E03db9F615035DfBf9192315f",
      priceCents: 9_000,
      incentiveAmountMicros: 1_000_000,
      cashbackMicros: 600_000,
      agentShareMicros: 400_000,
      merchantCategoryCode: "5732",
      qualityTier: "high",
    },
    agent: {
      agentId: 1810,
      walletAddress: "0x74882c29b00c0b427D2f901adA897DcCa850b219",
    },
    availableBudgetCents: 10_000,
    allowedMccs: ["5732"],
    allowedCategories: ["electronics"],
    reputation: reputation(),
    currentExposureCents: 0,
    userLimitCents: 10_000,
    policyLimitCents: 10_000,
    now: "2026-08-08T20:00:00.000Z",
    ...overrides,
  };
}

function dependencies(overrides: Partial<OrchestratorDependencies> = {}) {
  return {
    executeX402: async () => ({
      paymentId: "x402-tx-1",
      paymentRefHash: hash("4"),
      authorizationNonce: hash("a"),
      network: "eip155:10143" as const,
      x402Version: 2 as const,
      exactAmountMicros: 90_000_000,
      authorizationStatus: "authorized" as const,
      settlementStatus: "settled" as const,
    }),
    settleIncentive: async () => ({
      transactionHash: hash("5"),
      grossIncentiveMicros: 1_000_000,
      cashbackMicros: 600_000,
      agentShareMicros: 400_000,
      realizedCashbackMicros: 600_000,
    }),
    store: new InMemoryOrchestratorStore(),
    providerSecrets,
    ...overrides,
  } satisfies OrchestratorDependencies;
}

describe("Phase 10 decision authentication", () => {
  it("rejects tampering and replay", () => {
    const authenticator = new DecisionAuthenticator({ provider: "secret" });
    const unsigned: UnsignedGuardrailDecision = {
      version: "1.0",
      intentId: "11111111-1111-4111-8111-111111111111",
      providerId: "provider",
      guardrail: "budget",
      decision: "ALLOW",
      hard: true,
      constraints: { maxAmountCents: 10_000 },
      reasonCodes: ["WITHIN_BUDGET"],
      evidenceHash: hash("1"),
      issuedAt: "2026-08-08T20:00:00.000Z",
    };
    const signed = { ...unsigned, signature: authenticator.signer("provider")(unsigned) };
    assert.equal(authenticator.verifyAndConsume({ ...signed, decision: "DENY" }), false);
    assert.equal(authenticator.verifyAndConsume(signed), true);
    assert.equal(authenticator.verifyAndConsume(signed), false);
  });
});

describe("Phase 10 commerce orchestrator", () => {
  it("completes all eight stages", async () => {
    const result = await runCommerceOrchestrator(input(), dependencies());
    assert.equal(result.status, "COMPLETED");
    assert.equal(result.stages.length, 8);
    assert.deepEqual(result.stages.map((stage) => stage.status), Array(8).fill("complete"));
    assert.match(result.receiptHash ?? "", /^0x[0-9a-f]{64}$/);
    assert.match(result.capacityEvidenceHash ?? "", /^0x[0-9a-f]{64}$/);
  });

  it("fails closed on a hard budget violation without calling x402", async () => {
    let x402Calls = 0;
    const result = await runCommerceOrchestrator(
      input({
        intent: { ...input().intent, quotedAmountCents: 12_000 },
        selectedOffer: { ...input().selectedOffer, priceCents: 12_000 },
      }),
      dependencies({
        executeX402: async () => {
          x402Calls++;
          throw new Error("must not run");
        },
      }),
    );
    assert.equal(result.status, "DENIED");
    assert.equal(result.reasonCode, "HARD_DENY");
    assert.equal(x402Calls, 0);
    assert.equal(result.stages.find((stage) => stage.id === "x402")?.status, "blocked");
  });

  it("denies insufficient capacity before x402", async () => {
    const result = await runCommerceOrchestrator(
      input({ currentExposureCents: 10_000 }),
      dependencies(),
    );
    assert.equal(result.status, "DENIED");
    assert.equal(result.reasonCode, "CAPACITY_DENIED");
  });

  it("captures x402 and incentive failures with blocked downstream stages", async () => {
    const x402Failure = await runCommerceOrchestrator(
      input({ intent: { ...input().intent, intentId: "22222222-2222-4222-8222-222222222222" } }),
      dependencies({ executeX402: async () => { throw new Error("x402 unavailable"); } }),
    );
    assert.equal(x402Failure.reasonCode, "X402_FAILED");
    assert.equal(x402Failure.stages.find((stage) => stage.id === "payout")?.status, "blocked");

    const incentiveFailure = await runCommerceOrchestrator(
      input({ intent: { ...input().intent, intentId: "33333333-3333-4333-8333-333333333333" } }),
      dependencies({ settleIncentive: async () => { throw new Error("Facilitator unavailable"); } }),
    );
    assert.equal(incentiveFailure.reasonCode, "PAYOUT_FAILED");
    assert.equal(incentiveFailure.stages.find((stage) => stage.id === "reputation")?.status, "blocked");
  });

  it("returns an idempotent completed run without repeating side effects", async () => {
    let x402Calls = 0;
    let incentiveCalls = 0;
    const store = new InMemoryOrchestratorStore();
    const deps = dependencies({
      store,
      executeX402: async () => {
        x402Calls++;
        return {
          paymentId: "x402-tx-1",
          paymentRefHash: hash("4"),
          authorizationNonce: hash("a"),
          network: "eip155:10143" as const,
          x402Version: 2 as const,
          exactAmountMicros: 90_000_000,
          authorizationStatus: "authorized" as const,
          settlementStatus: "settled" as const,
        };
      },
      settleIncentive: async () => {
        incentiveCalls++;
        return {
          transactionHash: hash("5"),
          grossIncentiveMicros: 1_000_000,
          cashbackMicros: 600_000,
          agentShareMicros: 400_000,
          realizedCashbackMicros: 600_000,
        };
      },
    });
    const first = await runCommerceOrchestrator(input(), deps);
    const replay = await runCommerceOrchestrator(input(), deps);
    assert.equal(replay.runId, first.runId);
    assert.equal(x402Calls, 1);
    assert.equal(incentiveCalls, 1);
  });

  it("persists runs atomically", async () => {
    const directory = mkdtempSync(join(tmpdir(), "midnightx402-orchestrator-"));
    const filePath = join(directory, "runs.json");
    await runCommerceOrchestrator(input(), dependencies({ store: new FileOrchestratorStore(filePath) }));
    const restored = await new FileOrchestratorStore(filePath).get(input().intent.intentId);
    assert.equal(restored?.status, "COMPLETED");
  });
});