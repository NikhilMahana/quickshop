import type { WalletRole } from "../wallets/types.js";
import { AGENT_REGISTRY_CAIP10 } from "./constants.js";

export type AgentCapability =
  | "x402-checkout"
  | "x402-payments"
  | "commerce-orchestration"
  | "guardrail-aware-spend"
  | "offer-matching"
  | "cashback-vault"
  | "merchant-payout"
  | "usdc-settlement";

export type AgentCard = {
  type: string;
  name: string;
  description: string;
  image?: string;
  services: Array<{ name: string; endpoint?: string }>;
  registrations: Array<{ agentId: number; agentRegistry: string }>;
  supportedTrust: string[];
  x402Support: boolean;
  capabilities: AgentCapability[];
  walletAddress: `0x${string}`;
  role: WalletRole | "commerce-agent" | "merchant";
};

export type AgentProfile = {
  role: WalletRole;
  label: string;
  name: string;
  description: string;
  walletAddress: `0x${string}`;
  capabilities: AgentCapability[];
  /** ERC-8004 agentId (tokenId) once registered */
  agentId?: number;
  agentURI?: string;
  registerTxHash?: `0x${string}`;
  registeredAt?: string;
  historyRefs: HistoryRef[];
};

export type HistoryRef = {
  id: string;
  kind: "usdc-transfer" | "x402-settlement" | "x402-authorize" | "erc8004-register" | "x402-payment" | "note";
  title: string;
  timestamp: string;
  amountUsdc?: string;
  txHash?: `0x${string}`;
  counterparty?: `0x${string}`;
  x402PaymentId?: string;
  meta?: Record<string, unknown>;
};

export type ProfilesFile = {
  network: "monad-testnet";
  caip2: "eip155:10143";
  identityRegistry: string;
  reputationRegistry: string;
  updatedAt: string;
  profiles: AgentProfile[];
};

export function buildAgentCard(input: {
  name: string;
  description: string;
  walletAddress: `0x${string}`;
  role: WalletRole;
  capabilities: AgentCapability[];
  agentId?: number;
}): AgentCard {
  const isAgent = input.role === "agent";
  return {
    type: "https://eips.ethereum.org/EIPS/eip-8004#registration-v1",
    name: input.name,
    description: input.description,
    services: isAgent
      ? [
          { name: "commerce-orchestrator", endpoint: "local://quickshop/agent" },
          { name: "x402-checkout", endpoint: "local://quickshop/x402" },
          { name: "x402-receive", endpoint: `eip155:10143:${input.walletAddress}` },
        ]
      : [
          { name: "merchant-offer", endpoint: `local://quickshop/merchant/${input.role}` },
          { name: "x402-pay", endpoint: `eip155:10143:${input.walletAddress}` },
        ],
    registrations:
      input.agentId !== undefined
        ? [{ agentId: input.agentId, agentRegistry: AGENT_REGISTRY_CAIP10 }]
        : [],
    supportedTrust: ["reputation"],
    x402Support: true,
    capabilities: input.capabilities,
    walletAddress: input.walletAddress,
    role: isAgent ? "commerce-agent" : "merchant",
  };
}

export function agentUriFromCard(card: AgentCard): string {
  const json = JSON.stringify(card);
  return `data:application/json;base64,${Buffer.from(json, "utf8").toString("base64")}`;
}

export const DEFAULT_CAPABILITIES: Record<WalletRole, AgentCapability[]> = {
  agent: [
    "x402-checkout",
    "x402-payments",
    "commerce-orchestration",
    "guardrail-aware-spend",
    "offer-matching",
    "cashback-vault",
  ],
  merchant1: ["merchant-payout", "x402-payments", "usdc-settlement"],
  merchant2: ["merchant-payout", "x402-payments", "usdc-settlement"],
  merchant3: ["merchant-payout", "x402-payments", "usdc-settlement"],
  merchant4: ["merchant-payout", "x402-payments", "usdc-settlement"],
};

export const DEFAULT_NAMES: Record<WalletRole, { name: string; description: string }> = {
  agent: {
    name: "QuickShop Commerce Agent",
    description:
      "Human-first commerce agent on Monad. Discovers via Shopify UCP, settles directly via x402 v2 with deterministic guardrails, returns 60% USDC cashback, and builds ERC-8004 reputation.",
  },
  merchant1: {
    name: "Merchant Wm1 — Scholar Systems",
    description: "Demo merchant wallet for laptop shared-value offers. Settles and pays incentives via x402 on Monad.",
  },
  merchant2: {
    name: "Merchant Wm2 — Degree Devices",
    description: "Demo merchant wallet for human-first laptop offers with zero or low agent commission.",
  },
  merchant3: {
    name: "Merchant Wm3 — Union Square Stay",
    description: "Demo hotel merchant wallet (MCC 7011) for overnight booking scenarios.",
  },
  merchant4: {
    name: "Merchant Wm4 — Edge Gear",
    description: "Demo merchant wallet for denial / budget-violation scenarios.",
  },
};
