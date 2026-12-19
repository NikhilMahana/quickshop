import type { WalletBundle } from "./types.js";
import { MONAD_TESTNET_USDC } from "./chains.js";

/**
 * Funding helpers for Monad testnet.
 * Official path (from Monad x402 docs):
 * - MON gas: https://faucet.monad.xyz
 * - USDC: https://faucet.circle.com (select Monad / Monad Testnet)
 */
export function fundingInstructions(bundle: WalletBundle) {
  const agent = bundle.wallets.find((w) => w.role === "agent")!;
  return {
    network: "Monad Testnet (eip155:10143)",
    usdcToken: MONAD_TESTNET_USDC,
    steps: [
      {
        title: "Get MON for gas",
        url: "https://faucet.monad.xyz",
        note: `Paste ${agent.address} (and merchant addresses as needed)`,
      },
      {
        title: "Get test USDC (Circle faucet)",
        url: "https://faucet.circle.com",
        note: "Select USDC → Monad Testnet → paste wallet → Send 1 USDC",
      },
      {
        title: "Verify balances",
        command: "npm run wallets -- balances",
      },
    ],
    addresses: bundle.wallets.map((w) => ({
      role: w.role,
      label: w.label,
      address: w.address,
      explorer: `https://testnet.monadvision.com/address/${w.address}`,
    })),
  };
}

export const CIRCLE_FAUCET_URL = "https://faucet.circle.com";
export const MONAD_FAUCET_URL = "https://faucet.monad.xyz";
