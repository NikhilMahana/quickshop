import { formatUnits, parseAbiItem } from "viem";
import { createMonadPublicClient } from "../wallets/balances.js";
import { MONAD_TESTNET_USDC } from "../wallets/chains.js";
import { loadWalletBundle } from "../wallets/store.js";
import type { WalletRole } from "../wallets/types.js";
import { appendHistory, getProfile, loadProfiles } from "./store.js";
import type { HistoryRef } from "./types.js";

const transferEvent = parseAbiItem(
  "event Transfer(address indexed from, address indexed to, uint256 value)",
);

/**
 * Pull recent USDC Transfer events for our wallets from Monad testnet
 * and attach them as history refs on agent profiles.
 * Monad RPC limits eth_getLogs to 100-block ranges.
 */
export async function syncUsdcHistory(options?: {
  lookbackBlocks?: number;
  rpcUrl?: string;
}): Promise<{ added: number; scanned: number }> {
  const lookback = options?.lookbackBlocks ?? 2_000;
  const chunkSize = 100n;
  const client = createMonadPublicClient(options?.rpcUrl);
  const bundle = loadWalletBundle();
  const addressToRole = new Map(
    bundle.wallets.map((w) => [w.address.toLowerCase(), w.role] as const),
  );

  const latest = await client.getBlockNumber();
  const start = latest > BigInt(lookback) ? latest - BigInt(lookback) : 0n;

  type TransferLog = {
    transactionHash: `0x${string}`;
    logIndex: number;
    blockNumber: bigint;
    from: `0x${string}`;
    to: `0x${string}`;
    value: bigint;
  };

  const byKey = new Map<string, TransferLog>();

  for (let from = start; from <= latest; from += chunkSize) {
    const to = from + chunkSize - 1n > latest ? latest : from + chunkSize - 1n;
    // Monad public RPC: ~25 req/sec — space batches
    await new Promise((r) => setTimeout(r, 120));
    const batch = await Promise.all(
      bundle.wallets.flatMap((w) => [
        client.getLogs({
          address: MONAD_TESTNET_USDC,
          event: transferEvent,
          args: { from: w.address },
          fromBlock: from,
          toBlock: to,
        }),
        client.getLogs({
          address: MONAD_TESTNET_USDC,
          event: transferEvent,
          args: { to: w.address },
          fromBlock: from,
          toBlock: to,
        }),
      ]),
    );
    for (const logs of batch) {
      for (const log of logs) {
        if (!log.transactionHash || log.blockNumber == null || log.logIndex == null) continue;
        if (!log.args.from || !log.args.to || log.args.value === undefined) continue;
        byKey.set(`${log.transactionHash}-${log.logIndex}`, {
          transactionHash: log.transactionHash,
          logIndex: log.logIndex,
          blockNumber: log.blockNumber,
          from: log.args.from,
          to: log.args.to,
          value: log.args.value,
        });
      }
    }
  }

  const relevant = [...byKey.values()];

  const profiles = loadProfiles();
  const existingIds = new Set(
    profiles.profiles.flatMap((p) => p.historyRefs.map((h) => h.id)),
  );

  let added = 0;
  const decimals = 6;
  const blockCache = new Map<bigint, Date>();

  async function tsFor(blockNumber: bigint) {
    const cached = blockCache.get(blockNumber);
    if (cached) return cached.toISOString();
    const block = await client.getBlock({ blockNumber });
    const d = new Date(Number(block.timestamp) * 1000);
    blockCache.set(blockNumber, d);
    return d.toISOString();
  }

  for (const log of relevant) {
    const txHash = log.transactionHash;
    const from = log.from;
    const to = log.to;
    const amount = formatUnits(log.value, decimals);
    const timestamp = await tsFor(log.blockNumber);

    const fromRole = addressToRole.get(from.toLowerCase());
    const toRole = addressToRole.get(to.toLowerCase());

    const isMerchantIncentive =
      fromRole !== undefined && fromRole !== "agent" && toRole === "agent";

    if (isMerchantIncentive && getProfile(fromRole)) {
      const id = `tx-out-${txHash}-${fromRole}`;
      if (!existingIds.has(id)) {
        const entry: HistoryRef = {
          id,
          kind: "usdc-transfer",
          title: `Sent ${amount} USDC → ${toRole ?? short(to)}`,
          timestamp,
          amountUsdc: amount,
          txHash,
          counterparty: to,
        };
        appendHistory(fromRole, entry);
        existingIds.add(id);
        added++;
      }
    }

    if (isMerchantIncentive && getProfile(toRole)) {
      const id = `tx-in-${txHash}-${toRole}`;
      if (!existingIds.has(id)) {
        const entry: HistoryRef = {
          id,
          kind: "usdc-transfer",
          title: `Received ${amount} USDC ← ${fromRole ?? short(from)}`,
          timestamp,
          amountUsdc: amount,
          txHash,
          counterparty: from,
        };
        appendHistory(toRole, entry);
        existingIds.add(id);
        added++;
      }
    }
  }

  return { added, scanned: relevant.length };
}

function short(addr: string) {
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`;
}

export function recordTransferHistory(input: {
  fromRole: WalletRole;
  toRole: WalletRole;
  amountUsdc: string;
  txHash: `0x${string}`;
  filePath?: string;
}) {
  if (input.fromRole === "agent" || input.toRole !== "agent") {
    throw new Error(
      "Commerce incentive history only accepts merchant-to-agent USDC transfers",
    );
  }

  const ts = new Date().toISOString();
  const path = input.filePath;
  if (getProfile(input.fromRole, path)) {
    appendHistory(
      input.fromRole,
      {
        id: `tx-out-${input.txHash}-${input.fromRole}`,
        kind: "usdc-transfer",
        title: `Sent ${input.amountUsdc} USDC → ${input.toRole}`,
        timestamp: ts,
        amountUsdc: input.amountUsdc,
        txHash: input.txHash,
      },
      path,
    );
  }
  if (getProfile(input.toRole, path)) {
    appendHistory(
      input.toRole,
      {
        id: `tx-in-${input.txHash}-${input.toRole}`,
        kind: "usdc-transfer",
        title: `Received ${input.amountUsdc} USDC ← ${input.fromRole}`,
        timestamp: ts,
        amountUsdc: input.amountUsdc,
        txHash: input.txHash,
      },
      path,
    );
  }
}
