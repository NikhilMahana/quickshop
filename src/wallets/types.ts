export type WalletRole =
  | "agent"
  | "merchant1"
  | "merchant2"
  | "merchant3"
  | "merchant4";

export const WALLET_ROLES: WalletRole[] = [
  "agent",
  "merchant1",
  "merchant2",
  "merchant3",
  "merchant4",
];

export const WALLET_LABELS: Record<WalletRole, string> = {
  agent: "Wa1 (agent)",
  merchant1: "Wm1 (merchant 1)",
  merchant2: "Wm2 (merchant 2)",
  merchant3: "Wm3 (merchant 3)",
  merchant4: "Wm4 (merchant 4)",
};

export type GeneratedWallet = {
  role: WalletRole;
  label: string;
  address: `0x${string}`;
  privateKey: `0x${string}`;
};

export type WalletBundle = {
  network: "monad-testnet";
  caip2: "eip155:10143";
  createdAt: string;
  wallets: GeneratedWallet[];
};

export type PublicWallet = Omit<GeneratedWallet, "privateKey">;

export type PublicWalletBundle = Omit<WalletBundle, "wallets"> & {
  wallets: PublicWallet[];
};
