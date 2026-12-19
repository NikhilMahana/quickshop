import { evaluateCapacity } from "../capacity/index.js";
import { evaluateBudget, evaluateDomainPolicy, evaluateMerchantRisk } from "../phases/phase2/agents.js";
import { compilePolicy } from "../phases/phase2/compiler.js";
import { buildCommerceReceipt } from "../receipts/index.js";
import { hashReceipt } from "../receipts/hash.js";
import { assertX402Guardrails, deterministicX402Nonce } from "../x402/index.js";
import { DecisionAuthenticator } from "./auth.js";
import {
  orchestratorInputSchema,
  orchestratorResultSchema,
  type OrchestratorDependencies,
  type OrchestratorResult,
  type OrchestratorStage,
} from "./contracts.js";

function blocked(after: string): OrchestratorStage[] {
  const ids = ["identity", "intent", "offers", "guardrails", "authorization", "x402", "payout", "reputation"] as const;
  const index = ids.indexOf(after as typeof ids[number]);
  return ids.slice(index + 1).map((id) => ({ id, status: "blocked", title: id, detail: "Blocked by prior decision" }));
}

export async function runCommerceOrchestrator(
  inputRaw: unknown,
  dependencies: OrchestratorDependencies,
): Promise<OrchestratorResult> {
  const input = orchestratorInputSchema.parse(inputRaw);
  const existing = await dependencies.store.get(input.intent.intentId);
  if (existing) return existing;
  const stages: OrchestratorStage[] = [
    { id: "identity", status: "complete", title: "Agent identity", detail: `ERC-8004 agent #${input.agent.agentId}` },
    { id: "intent", status: "complete", title: "Purchase intent", detail: input.intent.description ?? input.intent.category },
    {
      id: "offers",
      status: "complete",
      title: "Human-first offer",
      detail: input.selectedOffer.title,
      evidence: { priceCents: input.selectedOffer.priceCents, cashbackMicros: input.selectedOffer.cashbackMicros },
    },
  ];
  const auth = new DecisionAuthenticator(dependencies.providerSecrets);
  const context = (providerId: string) => ({ providerId, issuedAt: input.now, sign: auth.signer(providerId) });
  const decisions = [
    evaluateBudget(input.intent, context("budget-provider"), input.availableBudgetCents),
    evaluateMerchantRisk(input.intent, context("merchant-provider"), { allowedMccs: input.allowedMccs }),
    evaluateDomainPolicy(input.intent, context("domain-provider"), {
      allowedCategories: input.allowedCategories,
      maxAmountCents: input.policyLimitCents,
      expiresAt: input.intent.expiresAt,
    }),
  ];
  const compiled = compilePolicy(input.intent, decisions, {
    now: input.now,
    verifySignature: (decision) => auth.verifyAndConsume(decision),
  });
  if (compiled.decision === "DENY") {
    stages.push({ id: "guardrails", status: "denied", title: "Guardrails denied", detail: compiled.detail });
    stages.push(...blocked("guardrails"));
    const result = orchestratorResultSchema.parse({
      version: "1.0",
      runId: hashReceipt({ intentId: input.intent.intentId, code: compiled.code }),
      intentId: input.intent.intentId,
      status: "DENIED",
      stages,
      reasonCode: compiled.code,
      completedAt: input.now,
    });
    await dependencies.store.put(result);
    return result;
  }
  stages.push({
    id: "guardrails",
    status: "complete",
    title: "Guardrails compiled",
    detail: "All mandatory policies allowed (exact ceiling)",
    evidence: { policyBundleHash: compiled.policyBundleHash, ...compiled.policy },
  });
  const capacity = evaluateCapacity({
    version: "1.0",
    agentId: input.agent.agentId,
    reputation: input.reputation,
    currentExposureCents: input.currentExposureCents,
    userLimitCents: input.userLimitCents,
    policyLimitCents: Math.min(input.policyLimitCents, compiled.policy.maxAmountCents),
    requestedAmountCents: input.selectedOffer.priceCents,
    evaluatedAt: input.now,
    ttlSeconds: 900,
  });
  if (capacity.decision === "DENY") {
    stages.push({ id: "authorization", status: "denied", title: "Capacity denied", detail: capacity.reasonCodes.join(", ") });
    stages.push(...blocked("authorization"));
    const result = orchestratorResultSchema.parse({
      version: "1.0",
      runId: hashReceipt({ intentId: input.intent.intentId, capacity: capacity.evidenceHash }),
      intentId: input.intent.intentId,
      status: "DENIED",
      stages,
      capacityEvidenceHash: capacity.evidenceHash,
      reasonCode: "CAPACITY_DENIED",
      completedAt: input.now,
    });
    await dependencies.store.put(result);
    return result;
  }
  stages.push({
    id: "authorization",
    status: "complete",
    title: "Capacity allowed",
    detail: `${capacity.authorizedCapacityCents} cents available`,
    evidence: { tier: capacity.tier, validUntil: capacity.validUntil },
  });

  // Pre-flight exact x402 guardrail verification (no 1.2x card padding)
  const preflight = assertX402Guardrails({
    amountCents: input.selectedOffer.priceCents,
    hardCeilingCents: compiled.policy.maxAmountCents,
    authorizedCapacityCents: capacity.authorizedCapacityCents,
    merchantCategoryCode: input.selectedOffer.merchantCategoryCode,
    allowedMccs: compiled.policy.allowedMccs,
    expiresAt: compiled.policy.expiresAt,
    now: input.now,
    nonce: deterministicX402Nonce(`${input.intent.intentId}:${input.selectedOffer.merchantAddress}`),
  });
  if (!preflight.ok) {
    stages.push({ id: "x402", status: "denied", title: "x402 guardrail denied", detail: preflight.detail });
    stages.push(...blocked("x402"));
    const result = orchestratorResultSchema.parse({
      version: "1.0",
      runId: hashReceipt({ intentId: input.intent.intentId, code: preflight.code }),
      intentId: input.intent.intentId,
      status: "DENIED",
      stages,
      reasonCode: preflight.code,
      completedAt: input.now,
    });
    await dependencies.store.put(result);
    return result;
  }

  try {
    const x402 = await dependencies.executeX402(input, compiled.policy, capacity.authorizedCapacityCents);
    stages.push({
      id: "x402",
      status: "complete",
      title: "x402 v2 settled",
      detail: `${x402.exactAmountMicros} micro-USDC · ${x402.paymentId}`,
      evidence: x402,
    });
    const incentive = await dependencies.settleIncentive(input, x402);
    stages.push({
      id: "payout",
      status: "complete",
      title: "Cashback & agent split settled",
      detail: incentive.transactionHash,
      evidence: incentive,
    });
    const receipt = buildCommerceReceipt({
      version: "1.0",
      commerceEventId: input.intent.intentId,
      agent: input.agent,
      intentHash: hashReceipt(input.intent),
      offerHash: hashReceipt(input.selectedOffer),
      policyBundleHash: compiled.policyBundleHash,
      context: { category: input.intent.category, policyViolationCount: 0 },
      settlement: {
        rail: "x402",
        x402Version: 2,
        network: "eip155:10143",
        paymentId: x402.paymentId,
        paymentRefHash: x402.paymentRefHash,
        authorizationNonce: x402.authorizationNonce,
        outcome: "SETTLED",
        completionReason: "X402_SETTLEMENT",
        facilitatorRef: x402.facilitatorRef,
      },
      purchaseAmountCents: input.selectedOffer.priceCents,
      payment: {
        selectedMerchantAddress: input.selectedOffer.merchantAddress,
        monadIncentiveTxHash: incentive.transactionHash,
        grossIncentiveMicros: incentive.grossIncentiveMicros,
        cashbackMicros: incentive.cashbackMicros,
        agentShareMicros: incentive.agentShareMicros,
      },
      realizedCashbackMicros: incentive.realizedCashbackMicros,
      timestamp: input.now,
    });
    const nextCapacity = evaluateCapacity({
      version: "1.0",
      agentId: input.agent.agentId,
      reputation: {
        ...input.reputation,
        uniqueCommerceEvents: input.reputation.uniqueCommerceEvents + 1,
        verifiedSettlementCount: input.reputation.verifiedSettlementCount + 1,
        settledVolumeCents: input.reputation.settledVolumeCents + input.selectedOffer.priceCents,
        effectiveSpendCents: input.reputation.effectiveSpendCents + input.selectedOffer.priceCents,
        verifiedAgentEarningsMicros: input.reputation.verifiedAgentEarningsMicros + incentive.agentShareMicros,
        verifiedUserCashbackMicros: input.reputation.verifiedUserCashbackMicros + incentive.realizedCashbackMicros,
        settlementRateBasisPoints: 10_000,
        evidenceHash: receipt.receiptHash,
      },
      currentExposureCents: 0,
      userLimitCents: input.userLimitCents,
      policyLimitCents: input.policyLimitCents,
      evaluatedAt: input.now,
      ttlSeconds: 900,
    });
    stages.push({
      id: "reputation",
      status: "complete",
      title: "ERC-8004 reputation & capacity updated",
      detail: `Next capacity ${nextCapacity.authorizedCapacityCents} cents`,
      evidence: { receiptHash: receipt.receiptHash, capacityEvidenceHash: nextCapacity.evidenceHash },
    });
    const result = orchestratorResultSchema.parse({
      version: "1.0",
      runId: hashReceipt({ receipt: receipt.receiptHash, capacity: nextCapacity.evidenceHash }),
      intentId: input.intent.intentId,
      status: "COMPLETED",
      stages,
      receiptHash: receipt.receiptHash,
      capacityEvidenceHash: nextCapacity.evidenceHash,
      completedAt: input.now,
    });
    await dependencies.store.put(result);
    return result;
  } catch (error) {
    const failedAt = stages.some((stage) => stage.id === "x402") ? "payout" : "x402";
    stages.push({
      id: failedAt,
      status: "failed",
      title: `${failedAt} failed`,
      detail: error instanceof Error ? error.message : String(error),
    });
    stages.push(...blocked(failedAt));
    const result = orchestratorResultSchema.parse({
      version: "1.0",
      runId: hashReceipt({ intentId: input.intent.intentId, failedAt }),
      intentId: input.intent.intentId,
      status: "FAILED",
      stages,
      reasonCode: `${failedAt.toUpperCase()}_FAILED`,
      completedAt: input.now,
    });
    await dependencies.store.put(result);
    return result;
  }
}
