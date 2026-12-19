import { z } from "zod";
import { purchaseIntentSchema } from "../phases/phase2/schemas.js";
import { reputationMetricsSchema } from "../reputation/contracts.js";
import { receiptAddressSchema, receiptHashSchema } from "../receipts/contracts.js";

export const orchestratorOfferSchema = z
  .object({
    offerId: z.string().trim().min(1),
    productId: z.string().trim().min(1),
    title: z.string().trim().min(1),
    merchantName: z.string().trim().min(1),
    merchantAddress: receiptAddressSchema,
    priceCents: z.number().int().positive().safe(),
    incentiveAmountMicros: z.number().int().nonnegative().safe(),
    cashbackMicros: z.number().int().nonnegative().safe(),
    agentShareMicros: z.number().int().nonnegative().safe(),
    merchantCategoryCode: z.string().regex(/^\d{4}$/),
    qualityTier: z.enum(["low", "medium", "high"]),
  })
  .strict()
  .superRefine((offer, context) => {
    if (offer.cashbackMicros + offer.agentShareMicros !== offer.incentiveAmountMicros) {
      context.addIssue({ code: "custom", message: "Incentive split is inconsistent" });
    }
  });

export const orchestratorInputSchema = z
  .object({
    version: z.literal("1.0"),
    intent: purchaseIntentSchema,
    selectedOffer: orchestratorOfferSchema,
    agent: z.object({ agentId: z.number().int().positive(), walletAddress: receiptAddressSchema }),
    availableBudgetCents: z.number().int().positive().safe(),
    allowedMccs: z.array(z.string().regex(/^\d{4}$/)).min(1),
    allowedCategories: z.array(z.string().trim().min(1)).min(1),
    reputation: reputationMetricsSchema,
    currentExposureCents: z.number().int().nonnegative().safe(),
    userLimitCents: z.number().int().nonnegative().safe(),
    policyLimitCents: z.number().int().nonnegative().safe(),
    now: z.string().datetime({ offset: true }),
  })
  .strict();

export const orchestratorStageSchema = z.object({
  id: z.enum([
    "identity",
    "intent",
    "offers",
    "guardrails",
    "authorization",
    "x402",
    "payout",
    "reputation",
  ]),
  status: z.enum(["complete", "denied", "blocked", "failed"]),
  title: z.string(),
  detail: z.string(),
  evidence: z.record(z.string(), z.unknown()).optional(),
});

export const orchestratorResultSchema = z.object({
  version: z.literal("1.0"),
  runId: z.string(),
  intentId: z.string().uuid(),
  status: z.enum(["COMPLETED", "DENIED", "FAILED"]),
  stages: z.array(orchestratorStageSchema).length(8),
  receiptHash: receiptHashSchema.optional(),
  capacityEvidenceHash: receiptHashSchema.optional(),
  reasonCode: z.string().optional(),
  completedAt: z.string().datetime({ offset: true }),
});

export type OrchestratorInput = z.infer<typeof orchestratorInputSchema>;
export type OrchestratorResult = z.infer<typeof orchestratorResultSchema>;
export type OrchestratorStage = z.infer<typeof orchestratorStageSchema>;

export type OrchestratorStore = {
  get(intentId: string): Promise<OrchestratorResult | undefined>;
  put(result: OrchestratorResult): Promise<void>;
};

export type X402ExecutionEvidence = {
  paymentId: string;
  paymentRefHash: string;
  authorizationNonce: string;
  network: "eip155:10143";
  x402Version: 2;
  exactAmountMicros: number;
  authorizationStatus: "authorized";
  settlementStatus: "settled";
  facilitatorRef?: string;
};

export type IncentiveEvidence = {
  transactionHash: string;
  grossIncentiveMicros: number;
  cashbackMicros: number;
  agentShareMicros: number;
  realizedCashbackMicros: number;
};

export type OrchestratorDependencies = {
  executeX402(
    input: OrchestratorInput,
    compiledPolicy: { maxAmountCents: number; allowedMccs: string[]; expiresAt: string },
    authorizedCapacityCents: number,
  ): Promise<X402ExecutionEvidence>;
  settleIncentive(input: OrchestratorInput, x402: X402ExecutionEvidence): Promise<IncentiveEvidence>;
  store: OrchestratorStore;
  providerSecrets: Record<string, string>;
};
