import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import type { PublicWalletBundle, WalletBundle, WalletRole } from "./types.js";
import { WALLET_ROLES } from "./types.js";

export const DEFAULT_WALLET_FILE = ".wallets.monad.json";
export const DEFAULT_PUBLIC_WALLET_FILE = "data/wallets.public.json";

export function walletFilePath(cwd = process.cwd()): string {
  return resolve(cwd, DEFAULT_WALLET_FILE);
}

export function loadWalletBundle(filePath = walletFilePath()): WalletBundle {
  if (!existsSync(filePath)) {
    throw new Error(
      `Wallet file not found: ${filePath}. Run: npm run wallets -- create`,
    );
  }
  return JSON.parse(readFileSync(filePath, "utf8")) as WalletBundle;
}

export function loadPublicWalletBundle(
  filePath = resolve(process.cwd(), DEFAULT_PUBLIC_WALLET_FILE),
): PublicWalletBundle {
  if (!existsSync(filePath)) {
    throw new Error(`Public wallet file not found: ${filePath}`);
  }
  return JSON.parse(readFileSync(filePath, "utf8")) as PublicWalletBundle;
}

export function saveWalletBundle(
  bundle: WalletBundle,
  filePath = walletFilePath(),
): void {
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, `${JSON.stringify(bundle, null, 2)}\n`, {
    mode: 0o600,
  });
}

/** Public addresses only — safe to commit / share with teammates. */
export function toPublicAddresses(bundle: WalletBundle) {
  return {
    network: bundle.network,
    caip2: bundle.caip2,
    createdAt: bundle.createdAt,
    wallets: bundle.wallets.map(({ role, label, address }) => ({
      role,
      label,
      address,
    })),
  };
}

export function bundleToEnvLines(bundle: WalletBundle): string {
  const lines: string[] = [
    "",
    "# --- Monad wallets (generated; do not commit private keys) ---",
    "MONAD_NETWORK=eip155:10143",
    "MONAD_RPC_URL=https://testnet-rpc.monad.xyz",
    "MONAD_USDC_ADDRESS=0x534b2f3A21130d7a60830c2Df862319e593943A3",
  ];

  const envKey = (role: WalletRole): { address: string; key: string } => {
    switch (role) {
      case "agent":
        return {
          address: "AGENT_WALLET_ADDRESS",
          key: "AGENT_WALLET_PRIVATE_KEY",
        };
      case "merchant1":
        return {
          address: "MERCHANT1_WALLET_ADDRESS",
          key: "MERCHANT1_WALLET_PRIVATE_KEY",
        };
      case "merchant2":
        return {
          address: "MERCHANT2_WALLET_ADDRESS",
          key: "MERCHANT2_WALLET_PRIVATE_KEY",
        };
      case "merchant3":
        return {
          address: "MERCHANT3_WALLET_ADDRESS",
          key: "MERCHANT3_WALLET_PRIVATE_KEY",
        };
      case "merchant4":
        return {
          address: "MERCHANT4_WALLET_ADDRESS",
          key: "MERCHANT4_WALLET_PRIVATE_KEY",
        };
    }
  };

  for (const role of WALLET_ROLES) {
    const wallet = bundle.wallets.find((w) => w.role === role)!;
    const keys = envKey(role);
    lines.push(`${keys.address}=${wallet.address}`);
    lines.push(`${keys.key}=${wallet.privateKey}`);
  }

  return `${lines.join("\n")}\n`;
}

export function appendEnvFromBundle(
  bundle: WalletBundle,
  envPath = resolve(process.cwd(), ".env"),
): void {
  const block = bundleToEnvLines(bundle);
  if (!existsSync(envPath)) {
    writeFileSync(envPath, `${block.trimStart()}\n`, { mode: 0o600 });
    return;
  }

  let existing = readFileSync(envPath, "utf8");
  // Strip a previous generated block if present.
  existing = existing.replace(
    /\n?# --- Monad wallets \(generated; do not commit private keys\) ---[\s\S]*$/m,
    "",
  );
  writeFileSync(envPath, `${existing.trimEnd()}\n${block}`, { mode: 0o600 });
}
