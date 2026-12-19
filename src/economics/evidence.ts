import type { IncentiveClaimRecord } from "./contracts.js";

export function settledClaimPaymentEvidence(record: IncentiveClaimRecord) {
  if (record.status !== "PAYMENT_SETTLED" || !record.paymentTransactionHash) {
    throw new Error("Incentive claim is not settled");
  }
  const cashbackMicros = Math.floor(
    (record.input.incentiveAmountMicros * record.input.cashbackBasisPoints) / 10_000,
  );
  return {
    selectedMerchantAddress: record.merchant.address,
    monadIncentiveTxHash: record.paymentTransactionHash,
    grossIncentiveMicros: record.input.incentiveAmountMicros,
    cashbackMicros,
    agentShareMicros: record.input.incentiveAmountMicros - cashbackMicros,
  };
}