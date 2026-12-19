import {
  createPublicClient,
  createWalletClient,
  formatEther,
  formatUnits,
  http,
  parseUnits,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import {
  ERC20_ABI,
  MONAD_TESTNET_USDC,
  monadTestnet,
} from "./chains.js";

export function createMonadPublicClient(rpcUrl?: string) {
  return createPublicClient({
    chain: monadTestnet,
    transport: http(rpcUrl ?? process.env.MONAD_RPC_URL ?? monadTestnet.rpcUrls.default.http[0]),
  });
}

export async function getNativeBalance(
  address: `0x${string}`,
  rpcUrl?: string,
): Promise<{ wei: bigint; formatted: string }> {
  const client = createMonadPublicClient(rpcUrl);
  const wei = await client.getBalance({ address });
  return { wei, formatted: formatEther(wei) };
}

export async function getUsdcBalance(
  address: `0x${string}`,
  token: `0x${string}` = MONAD_TESTNET_USDC,
  rpcUrl?: string,
): Promise<{ raw: bigint; formatted: string; decimals: number; symbol: string }> {
  const client = createMonadPublicClient(rpcUrl);
  const [raw, decimals, symbol] = await Promise.all([
    client.readContract({
      address: token,
      abi: ERC20_ABI,
      functionName: "balanceOf",
      args: [address],
    }),
    client.readContract({
      address: token,
      abi: ERC20_ABI,
      functionName: "decimals",
    }),
    client.readContract({
      address: token,
      abi: ERC20_ABI,
      functionName: "symbol",
    }),
  ]);

  return {
    raw,
    decimals,
    symbol,
    formatted: formatUnits(raw, decimals),
  };
}

export async function transferUsdc(options: {
  privateKey: Hex;
  to: `0x${string}`;
  amountUsdc: string;
  token?: `0x${string}`;
  rpcUrl?: string;
}): Promise<`0x${string}`> {
  const account = privateKeyToAccount(options.privateKey);
  const token = options.token ?? MONAD_TESTNET_USDC;
  const publicClient = createMonadPublicClient(options.rpcUrl);
  const walletClient = createWalletClient({
    account,
    chain: monadTestnet,
    transport: http(
      options.rpcUrl ?? process.env.MONAD_RPC_URL ?? monadTestnet.rpcUrls.default.http[0],
    ),
  });

  const decimals = await publicClient.readContract({
    address: token,
    abi: ERC20_ABI,
    functionName: "decimals",
  });
  const amount = parseUnits(options.amountUsdc, decimals);

  const hash = await walletClient.writeContract({
    address: token,
    abi: ERC20_ABI,
    functionName: "transfer",
    args: [options.to, amount],
  });

  await publicClient.waitForTransactionReceipt({ hash });
  return hash;
}
