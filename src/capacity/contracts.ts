import { z } from "zod";
import { receiptHashSchema } from "../receipts/contracts.js";
import { reputationMetricsSchema } from "../reputation/contracts.js";

export const capacityTierSchema = z.enum([
  "NEW",
  "ESTABLISHED",
  "TRUSTED",
  "RESTRICTED",
  "FROZEN",
]);

export const capacityEvaluationInputSchema = z
  .object({
    version: z.literal("1.0"),
    agentId: z.number().int().positive(),
    reputation: reputationMetricsSchema,
    currentExposureCents: z.number().int().nonnegative().safe(),
    userLimitCents: z.number().int().nonnegative().safe(),
    policyLimitCents: z.number().int().nonnegative().safe(),
    requestedAmountCents: z.number().int().positive().safe().optional(),
    evaluatedAt: z.string().datetime({ offset: true }),
    ttlSeconds: z.number().int().positive().max(86_400).default(900),
  })
  .strict()
  .superRefine((input, context) => {
    if (input.agentId !== input.reputation.agentId) {
      context.addIssue({
        code: "custom",
        path: ["reputation", "agentId"],
        message: "Capacity input and reputation metrics must reference the same agent",
      });
    }
  });

export const capacityEvaluationSchema = z
  .object({
    version: z.literal("1.0"),
    agentId: z.number().int().positive(),
    tier: capacityTierSchema,
    decision: z.enum(["ALLOW", "DENY"]),
    baseCapacityCents: z.number().int().nonnegative().safe(),
    reputationAdjustedCapacityCents: z.number().int().nonnegative().safe(),
    userLimitCents: z.number().int().nonnegative().safe(),
    policyLimitCents: z.number().int().nonnegative().safe(),
    currentExposureCents: z.number().int().nonnegative().safe(),
    authorizedCapacityCents: z.number().int().nonnegative().safe(),
    perTransactionLimitCents: z.number().int().nonnegative().safe(),
    requestedAmountCents: z.number().int().positive().safe().optional(),
    reasonCodes: z.array(z.string().regex(/^[A-Z][A-Z0-9_]*$/)).min(1),
    reputationEvidenceHash: receiptHashSchema,
    evidenceHash: receiptHashSchema,
    evaluatedAt: z.string().datetime({ offset: true }),
    validUntil: z.string().datetime({ offset: true }),
  })
  .strict();

export type CapacityTier = z.infer<typeof capacityTierSchema>;
export type CapacityEvaluationInput = z.infer<typeof capacityEvaluationInputSchema>;
export type CapacityEvaluation = z.infer<typeof capacityEvaluationSchema>;

export type X401Authorization = {
  version: "1.0";
  agentId: number;
  decision: "ALLOW" | "DENY";
  authorizedCapacityCents: number;
  perTransactionLimitCents: number;
  validUntil: string;
  evidenceHash: string;
};

export type X401AuthorizationAdapter = {
  publishAuthorization(
    authorization: X401Authorization,
  ): Promise<{ status: "PUBLISHED" | "PENDING"; reference: string }>;
};