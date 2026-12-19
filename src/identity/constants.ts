/** Monad testnet ERC-8004 registries (shared testnet deployment addresses). */
export const MONAD_TESTNET_IDENTITY_REGISTRY =
  "0x8004A818BFB912233c491871b3d84c89A494BD9e" as const;

export const MONAD_TESTNET_REPUTATION_REGISTRY =
  "0x8004B663056A597Dffe9eCcC1965A193B7388713" as const;

export const MONAD_TESTNET_CHAIN_ID = 10143;
export const MONAD_TESTNET_CAIP2 = "eip155:10143" as const;

export const AGENT_REGISTRY_CAIP10 =
  `eip155:${MONAD_TESTNET_CHAIN_ID}:${MONAD_TESTNET_IDENTITY_REGISTRY}` as const;

export const EXPLORER_ADDRESS_URL = (address: string) =>
  `https://testnet.monadvision.com/address/${address}`;

export const EXPLORER_TX_URL = (tx: string) =>
  `https://testnet.monadvision.com/tx/${tx}`;

export const SCAN8004_AGENT_URL = (agentId: string | number) =>
  `https://testnet.8004scan.io/agents/monad-testnet/${agentId}`;
