import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  compilePolicy,
  evaluateBudget,
  evaluateDomainPolicy,
  evaluateMerchantRisk,
  guardrailDecisionSchema,
  purchaseIntentSchema,
  type AgentContext,
  type GuardrailDecision,
  type PurchaseIntent,
} from "./index.js";

const NOW = "2026-08-08T18:00:00.000Z";
const SIGNATURE = "0xaaaa";

const intent: PurchaseIntent = purchaseIntentSchema.parse({
  version: "1.0",
  intentId: "11111111-1111-4111-8111-111111111111",
  category: "hotel",
  description: "Hotel tonight",
  quotedAmountCents: 28_000,
  hardBudgetCents: 30_000,
  merchantName: "Midnight Hotel",
  merchantCategoryCode: "7011",
  expiresAt: "2026-08-08T20:00:00.000Z",
  requestedGuardrails: ["budget", "merchant-risk", "domain-policy"],
});

function context(providerId: string, issuedAt = NOW, hard = true): AgentContext {
  return {
    providerId,
    issuedAt,
    hard,
    sign: () => SIGNATURE,
  };
}

function baselineDecisions(): GuardrailDecision[] {
  return [
    evaluateBudget(intent, context("budget-provider"), 30_000),
    evaluateMerchantRisk(intent, context("merchant-provider"), {
      allowedMccs: ["7011", "5812"],
    }),
    evaluateDomainPolicy(intent, context("domain-provider"), {
      allowedCategories: ["hotel"],
      maxAmountCents: 29_000,
      expiresAt: "2026-08-08T19:00:00.000Z",
    }),
  ];
}

const compileOptions = {
  now: NOW,
  verifySignature: (decision: GuardrailDecision) => decision.signature === SIGNATURE,
};

describe("Phase 2 schemas", () => {
  it("rejects malformed intents and unsigned decisions", () => {
    assert.equal(
      purchaseIntentSchema.safeParse({ ...intent, merchantCategoryCode: "701" }).success,
      false,
    );
    assert.equal(
      purchaseIntentSchema.safeParse({
        ...intent,
        requestedGuardrails: ["budget", "budget"],
      }).success,
      false,
    );
    const { signature: _signature, ...unsigned } = baselineDecisions()[0];
    assert.equal(guardrailDecisionSchema.safeParse(unsigned).success, false);
  });
});

describe("deterministic guardrail agents", () => {
  it("denies an over-budget quote", () => {
    const decision = evaluateBudget(intent, context("budget-provider"), 27_000);
    assert.equal(decision.decision, "DENY");
    assert.deepEqual(decision.reasonCodes, ["OVER_BUDGET"]);
    assert.equal(decision.constraints.maxAmountCents, 27_000);
  });

  it("denies a blocked merchant category", () => {
    const decision = evaluateMerchantRisk(intent, context("merchant-provider"), {
      allowedMccs: ["5812"],
    });
    assert.equal(decision.decision, "DENY");
    assert.deepEqual(decision.reasonCodes, ["BLOCKED_MCC"]);
  });

  it("denies a category outside domain policy", () => {
    const decision = evaluateDomainPolicy(intent, context("domain-provider"), {
      allowedCategories: ["electronics"],
    });
    assert.equal(decision.decision, "DENY");
    assert.deepEqual(decision.reasonCodes, ["CATEGORY_NOT_ALLOWED"]);
  });
});

describe("deterministic policy compiler", () => {
  it("composes the minimum cap, earliest expiry, and MCC intersection", () => {
    const result = compilePolicy(intent, baselineDecisions(), compileOptions);
    assert.equal(result.decision, "ALLOW");
    if (result.decision !== "ALLOW") return;

    assert.deepEqual(result.policy, {
      maxAmountCents: 29_000,
      allowedMccs: ["7011"],
      expiresAt: "2026-08-08T19:00:00.000Z",
    });
    assert.match(result.policyBundleHash, /^0x[0-9a-f]{64}$/);
    assert.equal(result.decisionHashes.length, 3);
  });

  it("rejects a mandatory hard deny", () => {
    const decisions = baselineDecisions();
    decisions[0] = evaluateBudget(intent, context("budget-provider"), 27_000);
    const result = compilePolicy(intent, decisions, compileOptions);
    assert.deepEqual(
      result.decision === "DENY" ? result.code : undefined,
      "HARD_DENY",
    );
  });

  it("rejects a missing mandatory decision", () => {
    const result = compilePolicy(intent, baselineDecisions().slice(0, 2), compileOptions);
    assert.deepEqual(
      result.decision === "DENY" ? result.code : undefined,
      "MISSING_MANDATORY_DECISION",
    );
  });

  it("rejects a stale mandatory decision", () => {
    const decisions = baselineDecisions();
    decisions[0] = evaluateBudget(
      intent,
      context("budget-provider", "2026-08-08T17:00:00.000Z"),
      30_000,
    );
    const result = compilePolicy(intent, decisions, compileOptions);
    assert.deepEqual(
      result.decision === "DENY" ? result.code : undefined,
      "STALE_MANDATORY_DECISION",
    );
  });

  it("rejects an invalid signature", () => {
    const decisions = baselineDecisions();
    decisions[0] = { ...decisions[0], signature: "0xbbbb" };
    const result = compilePolicy(intent, decisions, compileOptions);
    assert.deepEqual(
      result.decision === "DENY" ? result.code : undefined,
      "INVALID_SIGNATURE",
    );
  });

  it("rejects an empty hard MCC intersection", () => {
    const decisions = baselineDecisions();
    decisions[1] = {
      ...decisions[1],
      constraints: { allowedMccs: ["5812"] },
    };
    const result = compilePolicy(intent, decisions, compileOptions);
    assert.deepEqual(
      result.decision === "DENY" ? result.code : undefined,
      "EMPTY_MCC_INTERSECTION",
    );
  });

  it("rejects a quote above the compiled hard cap", () => {
    const decisions = baselineDecisions();
    decisions[0] = {
      ...decisions[0],
      constraints: { maxAmountCents: 27_000 },
    };
    const result = compilePolicy(intent, decisions, compileOptions);
    assert.deepEqual(
      result.decision === "DENY" ? result.code : undefined,
      "QUOTE_EXCEEDS_COMPILED_CAP",
    );
  });

  it("does not let an advisory decision loosen hard constraints", () => {
    const decisions = baselineDecisions();
    decisions.push({
      ...decisions[2],
      providerId: "advisory-provider",
      hard: false,
      constraints: {
        maxAmountCents: 999_999,
        allowedMccs: ["7995"],
        expiresAt: "2026-08-09T19:00:00.000Z",
      },
    });
    const result = compilePolicy(intent, decisions, compileOptions);
    assert.equal(result.decision, "ALLOW");
    if (result.decision !== "ALLOW") return;

    assert.deepEqual(result.policy, {
      maxAmountCents: 29_000,
      allowedMccs: ["7011"],
      expiresAt: "2026-08-08T19:00:00.000Z",
    });
  });
});