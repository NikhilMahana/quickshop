import {
  createPublicClient,
  createWalletClient,
  http,
  keccak256,
  stringToHex,
  type Abi,
  type Address,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import type { CapacityEvaluation } from "../capacity/contracts.js";
import type { CommerceReceipt, ReceiptOutcome } from "../receipts/contracts.js";
import { hashReceipt } from "../receipts/hash.js";
import { monadTestnet } from "../wallets/chains.js";

const OUTCOME_CODES: Record<ReceiptOutcome, number> = {
  AUTHORIZED: 1,
  SETTLED: 2,
  DECLINED: 3,
  REVERSED: 4,
  REFUNDED: 5,
  RECONCILIATION_REQUIRED: 6,
};

export type ReceiptRegistryPayload = {
  commerceEventId: Hex;
  receiptHash: Hex;
  agentId: bigint;
  revision: bigint;
  previousReceiptHash: Hex;
  outcome: number;
  evidenceHash: Hex;
};

export type CapacityRegistryPayload = {
  agentId: bigint;
  revision: bigint;
  allowed: boolean;
  authorizedCapacityCents: bigint;
  perTransactionLimitCents: bigint;
  validUntil: bigint;
  evidenceHash: Hex;
};

export function receiptRegistryPayload(receipt: CommerceReceipt): ReceiptRegistryPayload {
  return {
    commerceEventId: keccak256(stringToHex(receipt.commerceEventId)),
    receiptHash: receipt.receiptHash as Hex,
    agentId: BigInt(receipt.agent.agentId),
    revision: BigInt(receipt.revision),
    previousReceiptHash: (receipt.previousReceiptHash ?? `0x${"0".repeat(64)}`) as Hex,
    outcome: OUTCOME_CODES[receipt.settlement.outcome],
    evidenceHash: hashReceipt({
      intentHash: receipt.intentHash,
      offerHash: receipt.offerHash,
      policyBundleHash: receipt.policyBundleHash,
      x402PaymentRefHash: receipt.settlement.paymentRefHash,
      monadIncentiveTxHash: receipt.payment?.monadIncentiveTxHash,
    }),
  };
}

export function capacityRegistryPayload(
  evaluation: CapacityEvaluation,
  revision: number,
): CapacityRegistryPayload {
  return {
    agentId: BigInt(evaluation.agentId),
    revision: BigInt(revision),
    allowed: evaluation.decision === "ALLOW",
    authorizedCapacityCents: BigInt(evaluation.authorizedCapacityCents),
    perTransactionLimitCents: BigInt(evaluation.perTransactionLimitCents),
    validUntil: BigInt(Math.floor(Date.parse(evaluation.validUntil) / 1000)),
    evidenceHash: evaluation.evidenceHash as Hex,
  };
}

function clients(privateKey: Hex, rpcUrl?: string) {
  const account = privateKeyToAccount(privateKey);
  const transport = http(rpcUrl ?? process.env.MONAD_RPC_URL ?? monadTestnet.rpcUrls.default.http[0]);
  return {
    account,
    publicClient: createPublicClient({ chain: monadTestnet, transport }),
    walletClient: createWalletClient({ chain: monadTestnet, transport, account }),
  };
}

export async function publishCommerceReceipt(options: {
  receipt: CommerceReceipt;
  registry: Address;
  abi: Abi;
  privateKey: Hex;
  rpcUrl?: string;
}): Promise<Hex> {
  const payload = receiptRegistryPayload(options.receipt);
  const { publicClient, walletClient } = clients(options.privateKey, options.rpcUrl);
  const hash = await walletClient.writeContract({
    address: options.registry,
    abi: options.abi,
    functionName: "recordReceipt",
    args: [
      payload.commerceEventId,
      payload.receiptHash,
      payload.agentId,
      payload.revision,
      payload.previousReceiptHash,
      payload.outcome,
      payload.evidenceHash,
    ],
  });
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new Error("Receipt registry transaction failed");
  return hash;
}

export async function publishAgentCapacity(options: {
  evaluation: CapacityEvaluation;
  revision: number;
  registry: Address;
  abi: Abi;
  privateKey: Hex;
  rpcUrl?: string;
}): Promise<Hex> {
  const payload = capacityRegistryPayload(options.evaluation, options.revision);
  const { publicClient, walletClient } = clients(options.privateKey, options.rpcUrl);
  const hash = await walletClient.writeContract({
    address: options.registry,
    abi: options.abi,
    functionName: "setCapacity",
    args: [
      payload.agentId,
      payload.revision,
      payload.allowed,
      payload.authorizedCapacityCents,
      payload.perTransactionLimitCents,
      payload.validUntil,
      payload.evidenceHash,
    ],
  });
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new Error("Capacity registry transaction failed");
  return hash;
}