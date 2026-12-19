import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  buildCommerceReceipt,
  transitionCommerceReceipt,
  type ReceiptInput,
} from "../receipts/index.js";
import {
  FileReputationStore,
  ReputationIndexer,
  buildReputationFeedback,
} from "./index.js";

const hash = (character: string) => `0x${character.repeat(64)}`;

function receiptInput(
  commerceEventId: string,
  options: {
    outcome?: "SETTLED" | "DECLINED" | "AUTHORIZED";
    merchant?: string;
    category?: string;
    violations?: number;
    timestamp?: string;
  } = {},
): ReceiptInput {
  const outcome = options.outcome ?? "SETTLED";
  const hasPayment = outcome === "SETTLED";
  return {
    version: "1.0",
    commerceEventId,
    agent: {
      agentId: 1810,
      walletAddress: "0x74882c29b00c0b427D2f901adA897DcCa850b219",
    },
    intentHash: hash("1"),
    offerHash: hash("2"),
    policyBundleHash: hash("3"),
    context: {
      category: options.category ?? "electronics",
      policyViolationCount: options.violations ?? 0,
    },
    settlement: {
      rail: "x402",
      x402Version: 2,
      network: "eip155:10143",
      paymentId: `x402-${commerceEventId}`,
      paymentRefHash: hash(commerceEventId.endsWith("2") ? "4" : "5"),
      outcome,
      completionReason: outcome === "SETTLED" ? "X402_SETTLEMENT" : undefined,
    },
    purchaseAmountCents: 142_000,
    payment: hasPayment
      ? {
          selectedMerchantAddress:
            options.merchant ?? "0x9997E385078F995E03db9F615035DfBf9192315f",
          monadIncentiveTxHash: hash("6"),
          grossIncentiveMicros: 150_000_000,
          cashbackMicros: 90_000_000,
          agentShareMicros: 60_000_000,
        }
      : undefined,
    realizedCashbackMicros: hasPayment ? 90_000_000 : 0,
    timestamp: options.timestamp ?? "2026-08-08T20:00:00.000Z",
  };
}

describe("Phase 7 reputation indexer", () => {
  it("aggregates objective settlement economics", () => {
    const indexer = new ReputationIndexer();
    const receipt = buildCommerceReceipt(receiptInput("event-1"));
    const { metrics } = indexer.ingest(receipt);
    assert.equal(metrics.uniqueCommerceEvents, 1);
    assert.equal(metrics.verifiedSettlementCount, 1);
    assert.equal(metrics.settledVolumeCents, 142_000);
    assert.equal(metrics.effectiveSpendCents, 142_000);
    assert.equal(metrics.verifiedAgentEarningsMicros, 60_000_000);
    assert.equal(metrics.verifiedUserCashbackMicros, 90_000_000);
    assert.equal(metrics.settlementRateBasisPoints, 10_000);
  });

  it("does not double-count a duplicate receipt", () => {
    const indexer = new ReputationIndexer();
    const receipt = buildCommerceReceipt(receiptInput("event-1"));
    indexer.ingest(receipt);
    const replay = indexer.ingest(receipt);
    assert.equal(replay.metrics.uniqueCommerceEvents, 1);
    assert.equal(indexer.snapshot().events.length, 1);
  });

  it("replaces state on refund revision while preserving historical settlement", () => {
    const indexer = new ReputationIndexer();
    const settled = buildCommerceReceipt(receiptInput("event-1"));
    indexer.ingest(settled);
    const refunded = transitionCommerceReceipt(settled, {
      outcome: "REFUNDED",
      paymentRefHash: hash("7"),
      completionReason: "REFUND",
      timestamp: "2026-08-08T21:00:00.000Z",
    });
    const { metrics, event } = indexer.ingest(refunded);
    assert.equal(event.eventType, "OUTCOME_REVISED");
    assert.equal(metrics.uniqueCommerceEvents, 1);
    assert.equal(metrics.verifiedSettlementCount, 1);
    assert.equal(metrics.refundCount, 1);
    assert.equal(metrics.refundRateBasisPoints, 10_000);
    assert.equal(metrics.effectiveSpendCents, 0);
  });

  it("tracks declines, policy violations, categories, and counterparties", () => {
    const indexer = new ReputationIndexer();
    indexer.ingest(
      buildCommerceReceipt(
        receiptInput("event-1", {
          category: "electronics",
          violations: 1,
        }),
      ),
    );
    indexer.ingest(
      buildCommerceReceipt(
        receiptInput("event-2", {
          outcome: "DECLINED",
          category: "hotel",
          timestamp: "2026-08-08T21:00:00.000Z",
        }),
      ),
    );
    const metrics = indexer.metrics(1810);
    assert.equal(metrics.declineCount, 1);
    assert.equal(metrics.policyViolationCount, 1);
    assert.equal(metrics.uniqueCategories, 2);
    assert.equal(metrics.uniqueCounterparties, 1);
    assert.equal(metrics.settlementRateBasisPoints, 5_000);
  });

  it("rejects revisions that do not extend the indexed hash chain", () => {
    const indexer = new ReputationIndexer();
    const settled = buildCommerceReceipt(receiptInput("event-1"));
    indexer.ingest(settled);
    const refunded = transitionCommerceReceipt(settled, {
      outcome: "REFUNDED",
      paymentRefHash: hash("8"),
      completionReason: "REFUND",
      timestamp: "2026-08-08T21:00:00.000Z",
    });
    assert.throws(() =>
      indexer.ingest({ ...refunded, previousReceiptHash: hash("9") }),
    );
  });
});

describe("Phase 7 persistence and publication", () => {
  it("restores metrics and tracks publication idempotently", () => {
    const directory = mkdtempSync(join(tmpdir(), "midnightx402-reputation-"));
    const filePath = join(directory, "reputation.json");
    const store = new FileReputationStore(filePath);
    const receipt = buildCommerceReceipt(receiptInput("event-1"));
    const { event } = store.ingest(receipt);
    assert.equal(new FileReputationStore(filePath).metrics(1810).verifiedSettlementCount, 1);

    const publication = {
      eventId: event.eventId,
      transactionHash: hash("a"),
      publishedAt: "2026-08-08T22:00:00.000Z",
    };
    store.markPublished(publication);
    assert.equal(store.markPublished(publication).transactionHash, hash("a"));
    assert.throws(() =>
      store.markPublished({ ...publication, transactionHash: hash("b") }),
    );
  });

  it("builds a privacy-safe ERC-8004 feedback payload", () => {
    const indexer = new ReputationIndexer();
    const { event, metrics } = indexer.ingest(
      buildCommerceReceipt(receiptInput("event-1")),
    );
    const payload = buildReputationFeedback(event, metrics);
    assert.equal(payload.agentId, 1810n);
    assert.equal(payload.value, 10_000n);
    assert.equal(payload.valueDecimals, 2);
    assert.equal(payload.tag1, "commerce-reliability");
    const decoded = JSON.parse(
      Buffer.from(payload.feedbackURI.split(",")[1] ?? "", "base64").toString("utf8"),
    );
    assert.equal(decoded.metricsEvidenceHash, metrics.evidenceHash);
    assert.equal("userName" in decoded, false);
    assert.equal(payload.feedbackHash, metrics.evidenceHash);
  });
});