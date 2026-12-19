import type { ReputationMetrics } from "../reputation/contracts.js";

const hash = (character: string) => `0x${character.repeat(64)}`;

function reputation(): ReputationMetrics {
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
  };
}

function base(intentId: string) {
  return {
    version: "1.0" as const,
    intent: {
      version: "1.0" as const,
      intentId,
      category: "electronics",
      description: "Laptop for graduate school",
      quotedAmountCents: 9_000,
      hardBudgetCents: 10_000,
      merchantName: "Scholar Systems",
      merchantCategoryCode: "5732",
      expiresAt: "2026-08-09T23:00:00.000Z",
      requestedGuardrails: ["budget", "merchant-risk", "domain-policy"] as const,
    },
    selectedOffer: {
      offerId: "offer-scholar",
      productId: "shopify-product-scholar",
      title: "Scholar 14 Student Laptop",
      merchantName: "Scholar Systems",
      merchantAddress: "0x9997E385078F995E03db9F615035DfBf9192315f",
      priceCents: 9_000,
      incentiveAmountMicros: 1_000_000,
      cashbackMicros: 600_000,
      agentShareMicros: 400_000,
      merchantCategoryCode: "5732",
      qualityTier: "high" as const,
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
    now: "2026-08-09T20:00:00.000Z",
  };
}

export const DEMO_SCENARIOS = {
  success: base("44444444-4444-4444-8444-444444444444"),
  denial: {
    ...base("55555555-5555-4555-8555-555555555555"),
    intent: {
      ...base("55555555-5555-4555-8555-555555555555").intent,
      quotedAmountCents: 12_000,
      hardBudgetCents: 10_000,
    },
    selectedOffer: {
      ...base("55555555-5555-4555-8555-555555555555").selectedOffer,
      title: "Premium Laptop With High Incentive",
      priceCents: 12_000,
      incentiveAmountMicros: 5_000_000,
      cashbackMicros: 3_000_000,
      agentShareMicros: 2_000_000,
    },
  },
} as const;