import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { WALLET_LABELS, WALLET_ROLES, type GeneratedWallet, type WalletBundle } from "./types.js";
import { MONAD_TESTNET_CAIP2 } from "./chains.js";

export function createWalletBundle(): WalletBundle {
  const wallets: GeneratedWallet[] = WALLET_ROLES.map((role) => {
    const privateKey = generatePrivateKey();
    const account = privateKeyToAccount(privateKey);
    return {
      role,
      label: WALLET_LABELS[role],
      address: account.address,
      privateKey,
    };
  });

  return {
    network: "monad-testnet",
    caip2: MONAD_TESTNET_CAIP2,
    createdAt: new Date().toISOString(),
    wallets,
  };
}

export function getWallet(bundle: WalletBundle, role: GeneratedWallet["role"]): GeneratedWallet {
  const wallet = bundle.wallets.find((w) => w.role === role);
  if (!wallet) throw new Error(`Wallet role not found: ${role}`);
  return wallet;
}
