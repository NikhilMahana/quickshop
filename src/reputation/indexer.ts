import { commerceReceiptSchema, type CommerceReceipt } from "../receipts/contracts.js";
import { hashReceipt } from "../receipts/hash.js";
import {
  economicEventStateSchema,
  reputationEventSchema,
  reputationMetricsSchema,
  type EconomicEventState,
  type ReputationEvent,
  type ReputationMetrics,
} from "./contracts.js";

export class ReputationIndexer {
  private readonly states = new Map<string, EconomicEventState>();
  private readonly events = new Map<string, ReputationEvent>();

  constructor(initialStates: EconomicEventState[] = [], initialEvents: ReputationEvent[] = []) {
    for (const state of initialStates) {
      const parsed = economicEventStateSchema.parse(state);
      this.states.set(parsed.commerceEventId, parsed);
    }
    for (const event of initialEvents) {
      const parsed = reputationEventSchema.parse(event);
      this.events.set(parsed.eventId, parsed);
    }
  }

  ingest(receiptInput: unknown): { event: ReputationEvent; metrics: ReputationMetrics } {
    const receipt: CommerceReceipt = commerceReceiptSchema.parse(receiptInput);
    const existingEvent = this.events.get(receipt.receiptHash);
    if (existingEvent) {
      return { event: existingEvent, metrics: this.metrics(receipt.agent.agentId) };
    }

    const previous = this.states.get(receipt.commerceEventId);
    if (previous) {
      if (receipt.revision <= previous.latestRevision) {
        throw new Error("Receipt revision must advance monotonically");
      }
      if (receipt.previousReceiptHash !== previous.latestReceiptHash) {
        throw new Error("Receipt revision does not extend the indexed evidence chain");
      }
      if (receipt.agent.agentId !== previous.agentId) {
        throw new Error("Receipt revision cannot change agent identity");
      }
    } else if (receipt.revision !== 1 || receipt.previousReceiptHash) {
      throw new Error("First indexed receipt must be revision 1 without a predecessor");
    }

    const state = economicEventStateSchema.parse({
      commerceEventId: receipt.commerceEventId,
      agentId: receipt.agent.agentId,
      agentWallet: receipt.agent.walletAddress,
      latestReceiptHash: receipt.receiptHash,
      latestRevision: receipt.revision,
      latestOutcome: receipt.settlement.outcome,
      purchaseAmountCents: receipt.purchaseAmountCents,
      effectiveSpendCents: receipt.effectiveSpendCents,
      agentEarningsMicros: receipt.payment?.agentShareMicros ?? 0,
      userCashbackMicros: receipt.realizedCashbackMicros,
      selectedMerchantAddress: receipt.payment?.selectedMerchantAddress,
      category: receipt.context.category,
      policyViolationCount: receipt.context.policyViolationCount,
      everSettled: previous?.everSettled || receipt.settlement.outcome === "SETTLED",
      firstSeenAt: previous?.firstSeenAt ?? receipt.timestamp,
      lastUpdatedAt: receipt.timestamp,
    });
    this.states.set(receipt.commerceEventId, state);

    const metrics = this.metrics(receipt.agent.agentId);
    const event = reputationEventSchema.parse({
      version: "1.0",
      eventId: receipt.receiptHash,
      commerceEventId: receipt.commerceEventId,
      agentId: receipt.agent.agentId,
      receiptHash: receipt.receiptHash,
      previousReceiptHash: receipt.previousReceiptHash,
      revision: receipt.revision,
      outcome: receipt.settlement.outcome,
      eventType: previous ? "OUTCOME_REVISED" : "COMMERCE_OBSERVED",
      metricsEvidenceHash: metrics.evidenceHash,
      timestamp: receipt.timestamp,
    });
    this.events.set(event.eventId, event);
    return { event, metrics };
  }

  metrics(agentId: number): ReputationMetrics {
    const states = [...this.states.values()].filter((state) => state.agentId === agentId);
    const settled = states.filter((state) => state.everSettled);
    const refunds = states.filter((state) => state.latestOutcome === "REFUNDED").length;
    const reversals = states.filter((state) => state.latestOutcome === "REVERSED").length;
    const declines = states.filter((state) => state.latestOutcome === "DECLINED").length;
    const reconciliations = states.filter(
      (state) => state.latestOutcome === "RECONCILIATION_REQUIRED",
    ).length;
    const finalizedAttempts = states.filter((state) => state.latestOutcome !== "AUTHORIZED").length;
    const counterparties = new Set(
      states.flatMap((state) => state.selectedMerchantAddress ?? []),
    );
    const categories = new Set(states.map((state) => state.category));
    const firstActivityAt = states.map((state) => state.firstSeenAt).sort()[0];
    const lastActivityAt = states.map((state) => state.lastUpdatedAt).sort().at(-1);

    const metricPayload = {
      agentId,
      uniqueCommerceEvents: states.length,
      verifiedSettlementCount: settled.length,
      settledVolumeCents: settled.reduce(
        (total, state) => total + state.purchaseAmountCents,
        0,
      ),
      effectiveSpendCents: states.reduce(
        (total, state) => total + state.effectiveSpendCents,
        0,
      ),
      verifiedAgentEarningsMicros: states.reduce(
        (total, state) => total + state.agentEarningsMicros,
        0,
      ),
      verifiedUserCashbackMicros: states.reduce(
        (total, state) => total + state.userCashbackMicros,
        0,
      ),
      refundCount: refunds,
      reversalCount: reversals,
      declineCount: declines,
      reconciliationCount: reconciliations,
      policyViolationCount: states.reduce(
        (total, state) => total + state.policyViolationCount,
        0,
      ),
      uniqueCounterparties: counterparties.size,
      uniqueCategories: categories.size,
      settlementRateBasisPoints:
        finalizedAttempts === 0 ? 0 : Math.floor((settled.length * 10_000) / finalizedAttempts),
      refundRateBasisPoints:
        settled.length === 0 ? 0 : Math.floor((refunds * 10_000) / settled.length),
      firstActivityAt,
      lastActivityAt,
    };

    return reputationMetricsSchema.parse({
      ...metricPayload,
      evidenceHash: hashReceipt(metricPayload),
    });
  }

  snapshot() {
    return {
      states: [...this.states.values()],
      events: [...this.events.values()],
    };
  }
}