import { z } from "zod";

const isoTimestampSchema = z.string().datetime({ offset: true });
const centsSchema = z.number().int().positive();
const mccSchema = z.string().regex(/^\d{4}$/, "MCC must be exactly four digits");
const hexReferenceSchema = z.string().regex(/^0x[0-9a-fA-F]+$/, "Expected a 0x-prefixed hex value");

export const guardrailKindSchema = z.enum([
  "budget",
  "merchant-risk",
  "domain-policy",
]);

export const purchaseIntentSchema = z
  .object({
    version: z.literal("1.0").default("1.0"),
    intentId: z.string().uuid(),
    category: z.string().trim().min(1),
    description: z.string().trim().min(1).optional(),
    quotedAmountCents: centsSchema,
    hardBudgetCents: centsSchema,
    merchantName: z.string().trim().min(1),
    merchantCategoryCode: mccSchema,
    expiresAt: isoTimestampSchema,
    requestedGuardrails: z.array(guardrailKindSchema).min(1),
  })
  .superRefine((intent, context) => {
    if (new Set(intent.requestedGuardrails).size !== intent.requestedGuardrails.length) {
      context.addIssue({
        code: "custom",
        path: ["requestedGuardrails"],
        message: "requestedGuardrails must not contain duplicates",
      });
    }
  });

export const guardrailConstraintsSchema = z
  .object({
    maxAmountCents: centsSchema.optional(),
    allowedMccs: z.array(mccSchema).min(1).optional(),
    expiresAt: isoTimestampSchema.optional(),
  })
  .superRefine((constraints, context) => {
    if (
      constraints.allowedMccs &&
      new Set(constraints.allowedMccs).size !== constraints.allowedMccs.length
    ) {
      context.addIssue({
        code: "custom",
        path: ["allowedMccs"],
        message: "allowedMccs must not contain duplicates",
      });
    }
  });

export const guardrailDecisionSchema = z.object({
  version: z.literal("1.0"),
  intentId: z.string().uuid(),
  providerId: z.string().trim().min(1),
  guardrail: guardrailKindSchema,
  decision: z.enum(["ALLOW", "DENY"]),
  hard: z.boolean(),
  constraints: guardrailConstraintsSchema.default({}),
  reasonCodes: z.array(z.string().regex(/^[A-Z][A-Z0-9_]*$/)).min(1),
  evidenceHash: hexReferenceSchema,
  issuedAt: isoTimestampSchema,
  signature: hexReferenceSchema,
});

export const unsignedGuardrailDecisionSchema = guardrailDecisionSchema.omit({
  signature: true,
});

export type GuardrailKind = z.infer<typeof guardrailKindSchema>;
export type PurchaseIntent = z.infer<typeof purchaseIntentSchema>;
export type GuardrailConstraints = z.infer<typeof guardrailConstraintsSchema>;
export type GuardrailDecision = z.infer<typeof guardrailDecisionSchema>;
export type UnsignedGuardrailDecision = z.infer<typeof unsignedGuardrailDecisionSchema>;

export function parsePurchaseIntent(input: unknown): PurchaseIntent {
  return purchaseIntentSchema.parse(input);
}

export function parseGuardrailDecision(input: unknown): GuardrailDecision {
  return guardrailDecisionSchema.parse(input);
}