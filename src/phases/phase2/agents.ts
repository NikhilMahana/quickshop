import { createHash } from "node:crypto";
import {
  guardrailDecisionSchema,
  parsePurchaseIntent,
  type GuardrailConstraints,
  type GuardrailDecision,
  type GuardrailKind,
  type PurchaseIntent,
  type UnsignedGuardrailDecision,
} from "./schemas.js";

export type DecisionSigner = (decision: UnsignedGuardrailDecision) => string;

export type AgentContext = {
  providerId: string;
  issuedAt: string;
  sign: DecisionSigner;
  hard?: boolean;
};

function hashEvidence(value: unknown): string {
  return `0x${createHash("sha256").update(JSON.stringify(value)).digest("hex")}`;
}

function createDecision(input: {
  intent: PurchaseIntent;
  context: AgentContext;
  guardrail: GuardrailKind;
  decision: "ALLOW" | "DENY";
  constraints?: GuardrailConstraints;
  reasonCodes: string[];
  evidence: unknown;
}): GuardrailDecision {
  const unsigned: UnsignedGuardrailDecision = {
    version: "1.0",
    intentId: input.intent.intentId,
    providerId: input.context.providerId,
    guardrail: input.guardrail,
    decision: input.decision,
    hard: input.context.hard ?? true,
    constraints: input.constraints ?? {},
    reasonCodes: input.reasonCodes,
    evidenceHash: hashEvidence(input.evidence),
    issuedAt: input.context.issuedAt,
  };

  return guardrailDecisionSchema.parse({
    ...unsigned,
    signature: input.context.sign(unsigned),
  });
}

export function evaluateBudget(
  intentInput: unknown,
  context: AgentContext,
  availableBudgetCents: number,
): GuardrailDecision {
  const intent = parsePurchaseIntent(intentInput);
  if (!Number.isInteger(availableBudgetCents) || availableBudgetCents < 1) {
    throw new Error("availableBudgetCents must be an integer >= 1");
  }

  const maxAmountCents = Math.min(intent.hardBudgetCents, availableBudgetCents);
  const allowed = intent.quotedAmountCents <= maxAmountCents;

  return createDecision({
    intent,
    context,
    guardrail: "budget",
    decision: allowed ? "ALLOW" : "DENY",
    constraints: { maxAmountCents },
    reasonCodes: [allowed ? "WITHIN_BUDGET" : "OVER_BUDGET"],
    evidence: {
      quotedAmountCents: intent.quotedAmountCents,
      hardBudgetCents: intent.hardBudgetCents,
      availableBudgetCents,
      maxAmountCents,
    },
  });
}

export type MerchantRiskPolicy = {
  allowedMccs: string[];
  blockedMerchantNames?: string[];
};

export function evaluateMerchantRisk(
  intentInput: unknown,
  context: AgentContext,
  policy: MerchantRiskPolicy,
): GuardrailDecision {
  const intent = parsePurchaseIntent(intentInput);
  const blockedNames = new Set(
    (policy.blockedMerchantNames ?? []).map((name) => name.trim().toLowerCase()),
  );
  const merchantBlocked = blockedNames.has(intent.merchantName.toLowerCase());
  const mccAllowed = policy.allowedMccs.includes(intent.merchantCategoryCode);
  const allowed = !merchantBlocked && mccAllowed;

  let reasonCode = "APPROVED_MERCHANT_CATEGORY";
  if (merchantBlocked) reasonCode = "BLOCKED_MERCHANT";
  else if (!mccAllowed) reasonCode = "BLOCKED_MCC";

  return createDecision({
    intent,
    context,
    guardrail: "merchant-risk",
    decision: allowed ? "ALLOW" : "DENY",
    constraints: { allowedMccs: policy.allowedMccs },
    reasonCodes: [reasonCode],
    evidence: {
      merchantName: intent.merchantName,
      merchantCategoryCode: intent.merchantCategoryCode,
      policy,
    },
  });
}

export type DomainPolicy = {
  allowedCategories: string[];
  maxAmountCents?: number;
  expiresAt?: string;
};

export function evaluateDomainPolicy(
  intentInput: unknown,
  context: AgentContext,
  policy: DomainPolicy,
): GuardrailDecision {
  const intent = parsePurchaseIntent(intentInput);
  const categoryAllowed = policy.allowedCategories.includes(intent.category);
  const amountAllowed =
    policy.maxAmountCents === undefined || intent.quotedAmountCents <= policy.maxAmountCents;
  const policyExpiry = policy.expiresAt ?? intent.expiresAt;
  const withinPolicyWindow = Date.parse(context.issuedAt) < Date.parse(policyExpiry);
  const allowed = categoryAllowed && amountAllowed && withinPolicyWindow;

  let reasonCode = "DOMAIN_POLICY_APPROVED";
  if (!categoryAllowed) reasonCode = "CATEGORY_NOT_ALLOWED";
  else if (!amountAllowed) reasonCode = "DOMAIN_AMOUNT_EXCEEDED";
  else if (!withinPolicyWindow) reasonCode = "POLICY_WINDOW_EXPIRED";

  return createDecision({
    intent,
    context,
    guardrail: "domain-policy",
    decision: allowed ? "ALLOW" : "DENY",
    constraints: {
      maxAmountCents: policy.maxAmountCents,
      expiresAt: policyExpiry,
    },
    reasonCodes: [reasonCode],
    evidence: {
      category: intent.category,
      quotedAmountCents: intent.quotedAmountCents,
      policy,
    },
  });
}