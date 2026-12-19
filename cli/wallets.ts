#!/usr/bin/env node
/**
 * Monad wallet CLI — Wa1 (agent) + Wm1–Wm4 (merchants)
 *
 *   npm run wallets -- create
 *   npm run wallets -- list
 *   npm run wallets -- balances
 *   npm run wallets -- fund-help
 *   npm run wallets -- transfer --from merchant1 --to agent --amount 0.5
 */
import { existsSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  appendEnvFromBundle,
  createWalletBundle,
  fundingInstructions,
  getNativeBalance,
  getUsdcBalance,
  loadWalletBundle,
  saveWalletBundle,
  toPublicAddresses,
  transferUsdc,
  walletFilePath,
  type WalletRole,
  CIRCLE_FAUCET_URL,
  MONAD_FAUCET_URL,
  MONAD_TESTNET_USDC,
} from "../src/wallets/index.js";
import { recordTransferHistory, exportUiBundle } from "../src/identity/index.js";

function argValue(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx === -1) return undefined;
  return process.argv[idx + 1];
}

function hasFlag(flag: string): boolean {
  return process.argv.includes(flag);
}

function usage() {
  console.log(`Monad wallets (Wa1 + Wm1–Wm4)

Commands:
  create       Generate agent + 4 merchant wallets on Monad testnet
  list         Show addresses (no private keys)
  balances     Read MON + USDC balances on Monad testnet
  fund-help    Print Circle/Monad faucet instructions
  transfer     Send USDC between generated wallets (needs gas MON)

Examples:
  npm run wallets -- create
  npm run wallets -- create --force
  npm run wallets -- balances
  npm run wallets -- transfer --from merchant1 --to agent --amount 0.5
`);
}

function printAddresses(bundle: ReturnType<typeof createWalletBundle>) {
  for (const w of bundle.wallets) {
    console.log(`${w.label.padEnd(22)} ${w.address}`);
  }
}

async function main() {
  const command = process.argv[2] ?? "list";
  if (command === "help" || hasFlag("--help") || hasFlag("-h")) {
    usage();
    return;
  }

  switch (command) {
    case "create": {
      const path = walletFilePath();
      if (existsSync(path) && !hasFlag("--force")) {
        console.error(`Wallet file already exists: ${path}`);
        console.error(`Re-run with --force to overwrite, or use: npm run wallets -- list`);
        process.exitCode = 1;
        return;
      }

      const bundle = createWalletBundle();
      saveWalletBundle(bundle, path);
      appendEnvFromBundle(bundle);

      const publicPath = resolve(process.cwd(), "data/wallets.public.json");
      writeFileSync(publicPath, `${JSON.stringify(toPublicAddresses(bundle), null, 2)}\n`);

      console.log(`Created ${bundle.wallets.length} wallets for ${bundle.caip2}`);
      console.log(`Secrets file (gitignored): ${path}`);
      console.log(`Public addresses: ${publicPath}`);
      console.log(`Appended keys to .env (gitignored)`);
      console.log("");
      printAddresses(bundle);
      console.log("");
      console.log("Next — fund USDC + MON:");
      console.log(`  USDC: ${CIRCLE_FAUCET_URL}  (USDC → Monad Testnet)`);
      console.log(`  MON:  ${MONAD_FAUCET_URL}`);
      console.log(`  Then: npm run wallets -- balances`);
      break;
    }
    case "list": {
      const bundle = loadWalletBundle();
      console.log(`Network: ${bundle.network} (${bundle.caip2})`);
      console.log(`Created: ${bundle.createdAt}`);
      console.log(`USDC:    ${MONAD_TESTNET_USDC}`);
      console.log("");
      printAddresses(bundle);
      break;
    }
    case "balances": {
      const bundle = loadWalletBundle();
      console.log(`Reading Monad testnet balances…`);
      console.log(`USDC token: ${MONAD_TESTNET_USDC}\n`);
      for (const w of bundle.wallets) {
        const [mon, usdc] = await Promise.all([
          getNativeBalance(w.address),
          getUsdcBalance(w.address),
        ]);
        console.log(w.label);
        console.log(`  ${w.address}`);
        console.log(`  MON:  ${mon.formatted}`);
        console.log(`  USDC: ${usdc.formatted}`);
        console.log("");
      }
      break;
    }
    case "fund-help": {
      const bundle = loadWalletBundle();
      const help = fundingInstructions(bundle);
      console.log(JSON.stringify(help, null, 2));
      break;
    }
    case "transfer": {
      const fromRole = (argValue("--from") ?? "merchant1") as WalletRole;
      const toRole = (argValue("--to") ?? "agent") as WalletRole;
      const amount = argValue("--amount") ?? "0.5";
      const bundle = loadWalletBundle();
      const from = bundle.wallets.find((w) => w.role === fromRole);
      const to = bundle.wallets.find((w) => w.role === toRole);
      if (!from || !to) {
        throw new Error(`Unknown role. Use agent|merchant1|merchant2|merchant3|merchant4`);
      }
      if (fromRole === "agent" || toRole !== "agent") {
        throw new Error(
          "Purchases and merchant incentives settle directly via x402 v2 (EIP-3009 USDC) on Monad Testnet.",
        );
      }

      console.log(`Merchant incentive: ${amount} USDC`);
      console.log(`  from ${from.label} ${from.address}`);
      console.log(`  to   ${to.label} ${to.address}`);

      const mon = await getNativeBalance(from.address);
      if (mon.wei === 0n) {
        throw new Error(
          `Sender has 0 MON for gas. Fund at ${MONAD_FAUCET_URL} (Connect X/Discord if daily limit hits), then retry.`,
        );
      }

      const hash = await transferUsdc({
        privateKey: from.privateKey,
        to: to.address,
        amountUsdc: amount,
      });
      console.log(`tx: ${hash}`);
      console.log(`explorer: https://testnet.monadvision.com/tx/${hash}`);

      try {
        recordTransferHistory({
          fromRole,
          toRole,
          amountUsdc: amount,
          txHash: hash,
        });
        writeFileSync(
          resolve(process.cwd(), "data/ui-profiles.json"),
          `${JSON.stringify(exportUiBundle(), null, 2)}\n`,
        );
        console.log("Recorded on agent profiles (Phase 3 history)");
      } catch {
        // Profiles may not be bootstrapped yet
      }
      break;
    }
    default:
      usage();
      throw new Error(`Unknown command: ${command}`);
  }
}

main().catch((err) => {
  console.error("\nERROR:", err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
