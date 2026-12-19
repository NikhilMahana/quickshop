import { hashReceipt } from "../receipts/hash.js";
import {
  capacityEvaluationInputSchema,
  capacityEvaluationSchema,
  type CapacityEvaluation,
  type CapacityTier,
  type X401Authorization,
} from "./contracts.js";

const TIERS = [
  { tier: "NEW" as const, capacityCents: 10_000, perTransactionCents: 10_000 },
  {
    tier: "ESTABLISHED" as const,
    capacityCents: 25_000,
    perTransactionCents: 15_000,
  },
  {
    tier: "TRUSTED" as const,
    capacityCents: 50_000,
    perTransactionCents: 25_000,
  },
];

function tierIndex(settlements: number): number {
  if (settlements >= 5) return 2;
  if (settlements >= 1) return 1;
  return 0;
}

export function evaluateCapacity(inputRaw: unknown): CapacityEvaluation {
  const input = capacityEvaluationInputSchema.parse(inputRaw);
  const reasons: string[] = [];
  let index = tierIndex(input.reputation.verifiedSettlementCount);
  const originalTier = TIERS[index]!;

  const outcomePenaltySteps = Math.min(
    index,
    input.reputation.refundCount + input.reputation.reversalCount,
  );
  if (outcomePenaltySteps > 0) {
    index -= outcomePenaltySteps;
    reasons.push("OUTCOME_PENALTY_APPLIED");
  }
  if (
    input.reputation.uniqueCommerceEvents >= 3 &&
    input.reputation.settlementRateBasisPoints < 8_000 &&
    index > 0
  ) {
    index -= 1;
    reasons.push("LOW_SETTLEMENT_RATE");
  }

  let adjustedTier: CapacityTier = TIERS[index]!.tier;
  let reputationAdjustedCapacityCents = TIERS[index]!.capacityCents;
  let perTransactionLimitCents = TIERS[index]!.perTransactionCents;

  if (input.reputation.policyViolationCount > 0) {
    adjustedTier = "RESTRICTED";
    reputationAdjustedCapacityCents = Math.min(reputationAdjustedCapacityCents, 10_000);
    perTransactionLimitCents = Math.min(perTransactionLimitCents, 10_000);
    reasons.push("POLICY_VIOLATION_CAP");
  }
  if (input.reputation.reconciliationCount > 0) {
    adjustedTier = "FROZEN";
    reputationAdjustedCapacityCents = 0;
    perTransactionLimitCents = 0;
    reasons.push("RECONCILIATION_FREEZE");
  }

  const boundedCapacity = Math.min(
    reputationAdjustedCapacityCents,
    input.userLimitCents,
    input.policyLimitCents,
  );
  if (input.userLimitCents < reputationAdjustedCapacityCents) {
    reasons.push("USER_LIMIT_BOUND");
  }
  if (input.policyLimitCents < reputationAdjustedCapacityCents) {
    reasons.push("POLICY_LIMIT_BOUND");
  }
  const authorizedCapacityCents = Math.max(0, boundedCapacity - input.currentExposureCents);
  if (input.currentExposureCents > 0) reasons.push("EXPOSURE_DEDUCTED");
  perTransactionLimitCents = Math.min(
    perTransactionLimitCents,
    authorizedCapacityCents,
  );

  const requestedFits =
    input.requestedAmountCents === undefined ||
    input.requestedAmountCents <= perTransactionLimitCents;
  const decision = authorizedCapacityCents > 0 && requestedFits ? "ALLOW" : "DENY";
  if (!requestedFits) reasons.push("REQUEST_EXCEEDS_CAPACITY");
  if (authorizedCapacityCents === 0) reasons.push("NO_AVAILABLE_CAPACITY");
  if (reasons.length === 0) reasons.push(`${adjustedTier}_TIER_CAPACITY`);

  const validUntil = new Date(
    Date.parse(input.evaluatedAt) + input.ttlSeconds * 1000,
  ).toISOString();
  const payload = {
    version: "1.0" as const,
    agentId: input.agentId,
    tier: adjustedTier,
    decision,
    baseCapacityCents: originalTier.capacityCents,
    reputationAdjustedCapacityCents,
    userLimitCents: input.userLimitCents,
    policyLimitCents: input.policyLimitCents,
    currentExposureCents: input.currentExposureCents,
    authorizedCapacityCents,
    perTransactionLimitCents,
    requestedAmountCents: input.requestedAmountCents,
    reasonCodes: reasons,
    reputationEvidenceHash: input.reputation.evidenceHash,
    evaluatedAt: input.evaluatedAt,
    validUntil,
  };

  return capacityEvaluationSchema.parse({
    ...payload,
    evidenceHash: hashReceipt(payload),
  });
}

export function toX401Authorization(
  evaluation: CapacityEvaluation,
): X401Authorization {
  return {
    version: "1.0",
    agentId: evaluation.agentId,
    decision: evaluation.decision,
    authorizedCapacityCents: evaluation.authorizedCapacityCents,
    perTransactionLimitCents: evaluation.perTransactionLimitCents,
    validUntil: evaluation.validUntil,
    evidenceHash: evaluation.evidenceHash,
  };
}