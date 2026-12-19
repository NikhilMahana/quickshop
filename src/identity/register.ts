import {
  createPublicClient,
  createWalletClient,
  decodeEventLog,
  encodeFunctionData,
  http,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { monadTestnet } from "../wallets/chains.js";
import { identityRegistryAbi } from "./abi.js";
import {
  MONAD_TESTNET_IDENTITY_REGISTRY,
  AGENT_REGISTRY_CAIP10,
} from "./constants.js";
import {
  agentUriFromCard,
  buildAgentCard,
  DEFAULT_CAPABILITIES,
  DEFAULT_NAMES,
  type AgentProfile,
  type AgentCapability,
} from "./types.js";
import type { WalletRole } from "../wallets/types.js";

function rpc(url?: string) {
  return http(url ?? process.env.MONAD_RPC_URL ?? monadTestnet.rpcUrls.default.http[0]);
}

function agentIdFromReceipt(logs: { data: Hex; topics: [Hex, ...Hex[]] | [] }[]): number {
  for (const log of logs) {
    try {
      const decoded = decodeEventLog({
        abi: identityRegistryAbi,
        data: log.data,
        topics: log.topics,
      });
      if (decoded.eventName === "Registered") {
        return Number(decoded.args.agentId);
      }
    } catch {
      // not our event
    }
  }
  throw new Error("Registered event not found in receipt");
}

export async function registerAgentOnMonad(options: {
  privateKey: Hex;
  walletAddress: `0x${string}`;
  role: WalletRole;
  name?: string;
  description?: string;
  capabilities?: AgentCapability[];
  rpcUrl?: string;
}): Promise<{
  agentId: number;
  agentURI: string;
  txHash: `0x${string}`;
  card: ReturnType<typeof buildAgentCard>;
}> {
  const account = privateKeyToAccount(options.privateKey);
  if (account.address.toLowerCase() !== options.walletAddress.toLowerCase()) {
    throw new Error("privateKey does not match walletAddress");
  }

  const defaults = DEFAULT_NAMES[options.role];
  const draftCard = buildAgentCard({
    name: options.name ?? defaults.name,
    description: options.description ?? defaults.description,
    walletAddress: options.walletAddress,
    role: options.role,
    capabilities: options.capabilities ?? DEFAULT_CAPABILITIES[options.role],
  });

  // Spec flow: register → publish card with agentId → setAgentURI.
  // Use sendTransaction (not writeContract) — Monad RPC sometimes rejects
  // writeContract simulation with a misleading "insufficient balance".
  const bootstrapUri = agentUriFromCard(draftCard);

  const publicClient = createPublicClient({
    chain: monadTestnet,
    transport: rpc(options.rpcUrl),
  });
  const walletClient = createWalletClient({
    account,
    chain: monadTestnet,
    transport: rpc(options.rpcUrl),
  });

  const registerData = encodeFunctionData({
    abi: identityRegistryAbi,
    functionName: "register",
    args: [bootstrapUri],
  });
  const registerGas = await publicClient.estimateGas({
    account: account.address,
    to: MONAD_TESTNET_IDENTITY_REGISTRY,
    data: registerData,
  });
  const hash = await walletClient.sendTransaction({
    to: MONAD_TESTNET_IDENTITY_REGISTRY,
    data: registerData,
    gas: (registerGas * 120n) / 100n,
  });

  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") {
    throw new Error(`register tx failed: ${hash}`);
  }
  const agentId = agentIdFromReceipt(receipt.logs);

  const card = buildAgentCard({
    name: draftCard.name,
    description: draftCard.description,
    walletAddress: options.walletAddress,
    role: options.role,
    capabilities: draftCard.capabilities,
    agentId,
  });
  const finalUri = agentUriFromCard(card);

  const setUriData = encodeFunctionData({
    abi: identityRegistryAbi,
    functionName: "setAgentURI",
    args: [BigInt(agentId), finalUri],
  });
  const setUriGas = await publicClient.estimateGas({
    account: account.address,
    to: MONAD_TESTNET_IDENTITY_REGISTRY,
    data: setUriData,
  });
  const setUriHash = await walletClient.sendTransaction({
    to: MONAD_TESTNET_IDENTITY_REGISTRY,
    data: setUriData,
    gas: (setUriGas * 120n) / 100n,
  });
  await publicClient.waitForTransactionReceipt({ hash: setUriHash });

  return {
    agentId,
    agentURI: finalUri,
    txHash: hash,
    card,
  };
}

export async function readOnchainAgent(agentId: number, rpcUrl?: string) {
  const publicClient = createPublicClient({
    chain: monadTestnet,
    transport: rpc(rpcUrl),
  });

  const [owner, tokenURI, agentWallet] = [
    await publicClient.readContract({
      address: MONAD_TESTNET_IDENTITY_REGISTRY,
      abi: identityRegistryAbi,
      functionName: "ownerOf",
      args: [BigInt(agentId)],
    }),
    await publicClient.readContract({
      address: MONAD_TESTNET_IDENTITY_REGISTRY,
      abi: identityRegistryAbi,
      functionName: "tokenURI",
      args: [BigInt(agentId)],
    }),
    await publicClient.readContract({
      address: MONAD_TESTNET_IDENTITY_REGISTRY,
      abi: identityRegistryAbi,
      functionName: "getAgentWallet",
      args: [BigInt(agentId)],
    }),
  ];

  return {
    agentId,
    owner,
    tokenURI,
    agentWallet,
    registry: AGENT_REGISTRY_CAIP10,
  };
}

/** Recover a profile after an on-chain register that wasn't saved locally. */
export async function adoptRegistration(options: {
  role: WalletRole;
  label: string;
  walletAddress: `0x${string}`;
  agentId: number;
  registerTxHash: `0x${string}`;
  existing?: AgentProfile;
}) {
  const onchain = await readOnchainAgent(options.agentId);
  const meta = DEFAULT_NAMES[options.role];
  return profileFromRegistration({
    role: options.role,
    label: options.label,
    walletAddress: options.walletAddress,
    agentId: options.agentId,
    agentURI: onchain.tokenURI,
    registerTxHash: options.registerTxHash,
    capabilities: DEFAULT_CAPABILITIES[options.role],
    name: meta.name,
    description: meta.description,
    existing: options.existing,
  });
}

export function profileFromRegistration(input: {
  role: WalletRole;
  label: string;
  walletAddress: `0x${string}`;
  agentId: number;
  agentURI: string;
  registerTxHash: `0x${string}`;
  capabilities: AgentCapability[];
  name: string;
  description: string;
  existing?: AgentProfile;
}): AgentProfile {
  return {
    role: input.role,
    label: input.label,
    name: input.name,
    description: input.description,
    walletAddress: input.walletAddress,
    capabilities: input.capabilities,
    agentId: input.agentId,
    agentURI: input.agentURI,
    registerTxHash: input.registerTxHash,
    registeredAt: new Date().toISOString(),
    historyRefs: [
      ...(input.existing?.historyRefs ?? []),
      {
        id: `reg-${input.registerTxHash}`,
        kind: "erc8004-register",
        title: `Registered on ERC-8004 as agent #${input.agentId}`,
        timestamp: new Date().toISOString(),
        txHash: input.registerTxHash,
        meta: { registry: AGENT_REGISTRY_CAIP10 },
      },
    ],
  };
}
