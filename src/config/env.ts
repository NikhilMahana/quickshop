import { config as loadDotenv } from "dotenv";
import { resolve } from "node:path";

loadDotenv({ path: resolve(process.cwd(), ".env") });

export type QuickShopEnv = {
  monadNetwork: string;
  monadRpcUrl: string;
  monadUsdcAddress: string;
  x402FacilitatorUrl: string;
  cashbackVaultAddress?: string;
  commerceReceiptRegistryAddress?: string;
  agentCapacityRegistryAddress?: string;
  agentWalletPrivateKey?: string;
};

export function loadQuickShopEnv(): QuickShopEnv {
  return {
    monadNetwork: process.env.MONAD_NETWORK ?? "eip155:10143",
    monadRpcUrl: process.env.MONAD_RPC_URL ?? "https://testnet-rpc.monad.xyz",
    monadUsdcAddress:
      process.env.MONAD_USDC_ADDRESS ?? "0x534b2f3A21130d7a60830c2Df862319e593943A3",
    x402FacilitatorUrl: (
      process.env.X402_FACILITATOR_URL ?? "https://x402-facilitator.molandak.org"
    ).replace(/\/$/, ""),
    cashbackVaultAddress: process.env.CASHBACK_VAULT_ADDRESS || undefined,
    commerceReceiptRegistryAddress: process.env.COMMERCE_RECEIPT_REGISTRY_ADDRESS || undefined,
    agentCapacityRegistryAddress: process.env.AGENT_CAPACITY_REGISTRY_ADDRESS || undefined,
    agentWalletPrivateKey: process.env.AGENT_WALLET_PRIVATE_KEY || undefined,
  };
}
