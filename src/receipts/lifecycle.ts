import { buildCommerceReceipt } from "./builder.js";
import {
  type CommerceReceipt,
  type ReceiptOutcome,
} from "./contracts.js";

const ALLOWED_TRANSITIONS: Record<ReceiptOutcome, ReceiptOutcome[]> = {
  AUTHORIZED: ["SETTLED", "DECLINED", "REVERSED"],
  SETTLED: ["REFUNDED", "RECONCILIATION_REQUIRED"],
  DECLINED: [],
  REVERSED: [],
  REFUNDED: ["RECONCILIATION_REQUIRED"],
  RECONCILIATION_REQUIRED: [],
};

export type ReceiptTransition = {
  outcome: ReceiptOutcome;
  paymentRefHash: string;
  completionReason?: string;
  timestamp: string;
  realizedCashbackMicros?: number;
};

export function transitionCommerceReceipt(
  current: CommerceReceipt,
  transition: ReceiptTransition,
): CommerceReceipt {
  if (
    current.settlement.outcome === transition.outcome &&
    current.settlement.paymentRefHash === transition.paymentRefHash
  ) {
    return current;
  }
  if (!ALLOWED_TRANSITIONS[current.settlement.outcome].includes(transition.outcome)) {
    throw new Error(
      `Invalid receipt transition: ${current.settlement.outcome} -> ${transition.outcome}`,
    );
  }

  const {
    revision: _revision,
    previousReceiptHash: _previous,
    receiptHash: _hash,
    effectiveSpendCents: _effectiveSpendCents,
    cashbackCents: _cashbackCents,
    netHumanCostCents: _netHumanCostCents,
    ...input
  } = current;

  return buildCommerceReceipt(
    {
      ...input,
      settlement: {
        ...input.settlement,
        outcome: transition.outcome,
        paymentRefHash: transition.paymentRefHash,
        completionReason: transition.completionReason,
      },
      realizedCashbackMicros:
        transition.realizedCashbackMicros ?? input.realizedCashbackMicros,
      timestamp: transition.timestamp,
    },
    {
      revision: current.revision + 1,
      previousReceiptHash: current.receiptHash,
    },
  );
}
