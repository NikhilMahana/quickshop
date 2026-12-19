import {
  createPublicClient,
  createWalletClient,
  encodeFunctionData,
  http,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { reputationRegistryAbi } from "../identity/abi.js";
import { MONAD_TESTNET_REPUTATION_REGISTRY } from "../identity/constants.js";
import { monadTestnet } from "../wallets/chains.js";
import type { ReputationEvent, ReputationMetrics } from "./contracts.js";

export type ReputationFeedbackPayload = {
  agentId: bigint;
  value: bigint;
  valueDecimals: number;
  tag1: string;
  tag2: string;
  endpoint: string;
  feedbackURI: string;
  feedbackHash: Hex;
};

export function buildReputationFeedback(
  event: ReputationEvent,
  metrics: ReputationMetrics,
): ReputationFeedbackPayload {
  if (event.agentId !== metrics.agentId) {
    throw new Error("Reputation event and metrics refer to different agents");
  }
  const feedbackDocument = {
    type: "midnightx402-commerce-reputation-v1",
    commerceEventId: event.commerceEventId,
    receiptHash: event.receiptHash,
    metricsEvidenceHash: metrics.evidenceHash,
    dimensions: {
      verifiedSettlementCount: metrics.verifiedSettlementCount,
      settledVolumeCents: metrics.settledVolumeCents,
      refundCount: metrics.refundCount,
      policyViolationCount: metrics.policyViolationCount,
      verifiedAgentEarningsMicros: metrics.verifiedAgentEarningsMicros,
      verifiedUserCashbackMicros: metrics.verifiedUserCashbackMicros,
    },
  };

  return {
    agentId: BigInt(event.agentId),
    value: BigInt(metrics.settlementRateBasisPoints),
    valueDecimals: 2,
    tag1: "commerce-reliability",
    tag2: event.outcome.toLowerCase(),
    endpoint: "midnightx402:commerce-receipt",
    feedbackURI: `data:application/json;base64,${Buffer.from(
      JSON.stringify(feedbackDocument),
      "utf8",
    ).toString("base64")}`,
    feedbackHash: metrics.evidenceHash as Hex,
  };
}

export async function publishReputationFeedback(options: {
  event: ReputationEvent;
  metrics: ReputationMetrics;
  privateKey: Hex;
  rpcUrl?: string;
}): Promise<Hex> {
  const payload = buildReputationFeedback(options.event, options.metrics);
  const account = privateKeyToAccount(options.privateKey);
  const transport = http(
    options.rpcUrl ?? process.env.MONAD_RPC_URL ?? monadTestnet.rpcUrls.default.http[0],
  );
  const publicClient = createPublicClient({ chain: monadTestnet, transport });
  const walletClient = createWalletClient({ chain: monadTestnet, transport, account });
  const data = encodeFunctionData({
    abi: reputationRegistryAbi,
    functionName: "giveFeedback",
    args: [
      payload.agentId,
      payload.value,
      payload.valueDecimals,
      payload.tag1,
      payload.tag2,
      payload.endpoint,
      payload.feedbackURI,
      payload.feedbackHash,
    ],
  });
  const gas = await publicClient.estimateGas({
    account: account.address,
    to: MONAD_TESTNET_REPUTATION_REGISTRY,
    data,
  });
  const hash = await walletClient.sendTransaction({
    to: MONAD_TESTNET_REPUTATION_REGISTRY,
    data,
    gas: (gas * 120n) / 100n,
  });
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new Error("ERC-8004 feedback transaction failed");
  return hash;
}