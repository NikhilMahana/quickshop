import { z } from "zod";
import {
  receiptAddressSchema,
  receiptHashSchema,
  receiptOutcomeSchema,
} from "../receipts/contracts.js";

export const economicEventStateSchema = z
  .object({
    commerceEventId: z.string().trim().min(1),
    agentId: z.number().int().positive(),
    agentWallet: receiptAddressSchema,
    latestReceiptHash: receiptHashSchema,
    latestRevision: z.number().int().positive(),
    latestOutcome: receiptOutcomeSchema,
    purchaseAmountCents: z.number().int().nonnegative().safe(),
    effectiveSpendCents: z.number().int().nonnegative().safe(),
    agentEarningsMicros: z.number().int().nonnegative().safe(),
    userCashbackMicros: z.number().int().nonnegative().safe(),
    selectedMerchantAddress: receiptAddressSchema.optional(),
    category: z.string().trim().min(1),
    policyViolationCount: z.number().int().nonnegative().safe(),
    everSettled: z.boolean(),
    firstSeenAt: z.string().datetime({ offset: true }),
    lastUpdatedAt: z.string().datetime({ offset: true }),
  })
  .strict();

export const reputationMetricsSchema = z
  .object({
    agentId: z.number().int().positive(),
    uniqueCommerceEvents: z.number().int().nonnegative(),
    verifiedSettlementCount: z.number().int().nonnegative(),
    settledVolumeCents: z.number().int().nonnegative().safe(),
    effectiveSpendCents: z.number().int().nonnegative().safe(),
    verifiedAgentEarningsMicros: z.number().int().nonnegative().safe(),
    verifiedUserCashbackMicros: z.number().int().nonnegative().safe(),
    refundCount: z.number().int().nonnegative(),
    reversalCount: z.number().int().nonnegative(),
    declineCount: z.number().int().nonnegative(),
    reconciliationCount: z.number().int().nonnegative(),
    policyViolationCount: z.number().int().nonnegative().safe(),
    uniqueCounterparties: z.number().int().nonnegative(),
    uniqueCategories: z.number().int().nonnegative(),
    settlementRateBasisPoints: z.number().int().min(0).max(10_000),
    refundRateBasisPoints: z.number().int().min(0).max(10_000),
    firstActivityAt: z.string().datetime({ offset: true }).optional(),
    lastActivityAt: z.string().datetime({ offset: true }).optional(),
    evidenceHash: receiptHashSchema,
  })
  .strict();

export const reputationEventSchema = z
  .object({
    version: z.literal("1.0"),
    eventId: receiptHashSchema,
    commerceEventId: z.string().trim().min(1),
    agentId: z.number().int().positive(),
    receiptHash: receiptHashSchema,
    previousReceiptHash: receiptHashSchema.optional(),
    revision: z.number().int().positive(),
    outcome: receiptOutcomeSchema,
    eventType: z.enum(["COMMERCE_OBSERVED", "OUTCOME_REVISED"]),
    metricsEvidenceHash: receiptHashSchema,
    timestamp: z.string().datetime({ offset: true }),
  })
  .strict();

export type EconomicEventState = z.infer<typeof economicEventStateSchema>;
export type ReputationMetrics = z.infer<typeof reputationMetricsSchema>;
export type ReputationEvent = z.infer<typeof reputationEventSchema>;