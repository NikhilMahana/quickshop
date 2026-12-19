import { createHash } from "node:crypto";
import {
  guardrailDecisionSchema,
  purchaseIntentSchema,
  type GuardrailDecision,
  type GuardrailKind,
} from "./schemas.js";

export type CompiledPolicy = {
  maxAmountCents: number;
  allowedMccs: string[];
  expiresAt: string;
};

export type CompileFailureCode =
  | "INVALID_INTENT"
  | "INVALID_DECISION"
  | "INTENT_EXPIRED"
  | "INTENT_MISMATCH"
  | "DUPLICATE_PROVIDER"
  | "INVALID_SIGNATURE"
  | "MISSING_MANDATORY_DECISION"
  | "STALE_MANDATORY_DECISION"
  | "FUTURE_DECISION"
  | "HARD_DENY"
  | "QUOTE_EXCEEDS_COMPILED_CAP"
  | "EMPTY_MCC_INTERSECTION"
  | "POLICY_EXPIRED";

export type CompileResult =
  | {
      decision: "ALLOW";
      intentId: string;
      policy: CompiledPolicy;
      policyBundleHash: string;
      decisionHashes: string[];
      advisoryWarnings: string[];
    }
  | {
      decision: "DENY";
      intentId?: string;
      code: CompileFailureCode;
      detail: string;
    };

export type CompileOptions = {
  now: string;
  verifySignature: (decision: GuardrailDecision) => boolean;
  requiredGuardrails?: GuardrailKind[];
  maxDecisionAgeMs?: number;
};

function hash(value: unknown): string {
  return `0x${createHash("sha256").update(JSON.stringify(value)).digest("hex")}`;
}

function deny(
  code: CompileFailureCode,
  detail: string,
  intentId?: string,
): CompileResult {
  return { decision: "DENY", code, detail, intentId };
}

function intersect(left: string[], right: string[]): string[] {
  const rightSet = new Set(right);
  return left.filter((value) => rightSet.has(value));
}

export function compilePolicy(
  intentInput: unknown,
  decisionInputs: unknown[],
  options: CompileOptions,
): CompileResult {
  const parsedIntent = purchaseIntentSchema.safeParse(intentInput);
  if (!parsedIntent.success) {
    return deny("INVALID_INTENT", parsedIntent.error.issues[0]?.message ?? "Invalid intent");
  }

  const intent = parsedIntent.data;
  const nowMs = Date.parse(options.now);
  if (!Number.isFinite(nowMs)) {
    throw new Error("options.now must be a valid ISO-8601 timestamp");
  }
  if (Date.parse(intent.expiresAt) <= nowMs) {
    return deny("INTENT_EXPIRED", "Purchase intent has expired", intent.intentId);
  }

  const decisions: GuardrailDecision[] = [];
  for (const decisionInput of decisionInputs) {
    const parsedDecision = guardrailDecisionSchema.safeParse(decisionInput);
    if (!parsedDecision.success) {
      return deny(
        "INVALID_DECISION",
        parsedDecision.error.issues[0]?.message ?? "Invalid guardrail decision",
        intent.intentId,
      );
    }
    decisions.push(parsedDecision.data);
  }

  const providerIds = decisions.map((decision) => decision.providerId);
  if (new Set(providerIds).size !== providerIds.length) {
    return deny(
      "DUPLICATE_PROVIDER",
      "A provider may contribute at most one decision per intent",
      intent.intentId,
    );
  }

  for (const decision of decisions) {
    if (decision.intentId !== intent.intentId) {
      return deny(
        "INTENT_MISMATCH",
        `Decision from ${decision.providerId} is bound to another intent`,
        intent.intentId,
      );
    }
    if (!options.verifySignature(decision)) {
      return deny(
        "INVALID_SIGNATURE",
        `Signature verification failed for ${decision.providerId}`,
        intent.intentId,
      );
    }

    const issuedAtMs = Date.parse(decision.issuedAt);
    if (issuedAtMs > nowMs) {
      return deny(
        "FUTURE_DECISION",
        `Decision from ${decision.providerId} was issued in the future`,
        intent.intentId,
      );
    }
  }

  const requiredGuardrails = options.requiredGuardrails ?? intent.requestedGuardrails;
  const maxDecisionAgeMs = options.maxDecisionAgeMs ?? 5 * 60 * 1000;
  for (const requiredGuardrail of requiredGuardrails) {
    const mandatory = decisions.find(
      (decision) => decision.guardrail === requiredGuardrail && decision.hard,
    );
    if (!mandatory) {
      return deny(
        "MISSING_MANDATORY_DECISION",
        `Missing hard ${requiredGuardrail} decision`,
        intent.intentId,
      );
    }
    if (nowMs - Date.parse(mandatory.issuedAt) > maxDecisionAgeMs) {
      return deny(
        "STALE_MANDATORY_DECISION",
        `${requiredGuardrail} decision exceeded its allowed age`,
        intent.intentId,
      );
    }
  }

  const hardDecisions = decisions.filter((decision) => decision.hard);
  const hardDeny = hardDecisions.find((decision) => decision.decision === "DENY");
  if (hardDeny) {
    return deny(
      "HARD_DENY",
      `${hardDeny.guardrail} denied: ${hardDeny.reasonCodes.join(",")}`,
      intent.intentId,
    );
  }

  let maxAmountCents = intent.hardBudgetCents;
  let expiresAt = intent.expiresAt;
  let allowedMccs = [intent.merchantCategoryCode];

  for (const decision of hardDecisions) {
    if (decision.constraints.maxAmountCents !== undefined) {
      maxAmountCents = Math.min(maxAmountCents, decision.constraints.maxAmountCents);
    }
    if (
      decision.constraints.expiresAt !== undefined &&
      Date.parse(decision.constraints.expiresAt) < Date.parse(expiresAt)
    ) {
      expiresAt = decision.constraints.expiresAt;
    }
    if (decision.constraints.allowedMccs !== undefined) {
      allowedMccs = intersect(allowedMccs, decision.constraints.allowedMccs);
    }
  }

  if (intent.quotedAmountCents > maxAmountCents) {
    return deny(
      "QUOTE_EXCEEDS_COMPILED_CAP",
      `Quote ${intent.quotedAmountCents} exceeds compiled cap ${maxAmountCents}`,
      intent.intentId,
    );
  }
  if (allowedMccs.length === 0) {
    return deny(
      "EMPTY_MCC_INTERSECTION",
      "Hard MCC allowlists have no common value",
      intent.intentId,
    );
  }
  if (Date.parse(expiresAt) <= nowMs) {
    return deny("POLICY_EXPIRED", "Compiled policy is already expired", intent.intentId);
  }

  const decisionHashes = decisions
    .map((decision) => hash(decision))
    .sort((left, right) => left.localeCompare(right));
  const policy: CompiledPolicy = {
    maxAmountCents,
    allowedMccs: [...allowedMccs].sort(),
    expiresAt,
  };
  const advisoryWarnings = decisions
    .filter((decision) => !decision.hard && decision.decision === "DENY")
    .flatMap((decision) => decision.reasonCodes);

  return {
    decision: "ALLOW",
    intentId: intent.intentId,
    policy,
    decisionHashes,
    policyBundleHash: hash({
      intentId: intent.intentId,
      policy,
      decisionHashes,
    }),
    advisoryWarnings,
  };
}