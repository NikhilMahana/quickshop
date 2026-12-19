#!/usr/bin/env node
/**
 * Phase 3 — Agent Identity (ERC-8004 on Monad testnet)
 *
 *   npm run phase3 -- bootstrap     # seed local profiles from wallets
 *   npm run phase3 -- register      # register all roles on-chain (needs MON)
 *   npm run phase3 -- register --role agent
 *   npm run phase3 -- status
 *   npm run phase3 -- history --role agent --title "Settled hotel" --kind x402-settlement
 *   npm run phase3 -- sync-history   # pull USDC transfers from Monad into profiles
 *   npm run phase3 -- export-ui
 *   npm run ui                      # open Phase 3 profile UI
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { loadPublicWalletBundle, loadWalletBundle } from "../src/wallets/index.js";
import {
  appendHistory,
  DEFAULT_CAPABILITIES,
  DEFAULT_NAMES,
  exportUiBundle,
  getProfile,
  loadProfiles,
  profileFromRegistration,
  registerAgentOnMonad,
  readOnchainAgent,
  upsertProfile,
  SCAN8004_AGENT_URL,
  EXPLORER_TX_URL,
  syncUsdcHistory,
  type HistoryRef,
} from "../src/identity/index.js";
import type { WalletRole } from "../src/wallets/types.js";
import { WALLET_ROLES } from "../src/wallets/types.js";

function argValue(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx === -1) return undefined;
  return process.argv[idx + 1];
}

function hasFlag(flag: string): boolean {
  return process.argv.includes(flag);
}

function usage() {
  console.log(`Phase 3 — ERC-8004 Agent Identity (Monad testnet)

Commands:
  bootstrap   Create local profiles from Wa1/Wm1-4 wallets
  register    Register on ERC-8004 Identity Registry (--role optional)
  status      Show local + on-chain identity status
  history      Append a history ref to a profile
  sync-history Pull USDC Transfer events from Monad into profile history
  export-ui    Write data/ui-profiles.json for the Phase 3 UI

Examples:
  npm run phase3 -- bootstrap
  npm run phase3 -- register --role agent
  npm run phase3 -- register
  npm run phase3 -- sync-history
  npm run phase3 -- status
  npm run ui
`);
}

async function bootstrap() {
  const wallets = loadPublicWalletBundle();
  for (const w of wallets.wallets) {
    const existing = getProfile(w.role);
    const meta = DEFAULT_NAMES[w.role];
    upsertProfile({
      role: w.role,
      label: w.label,
      name: meta.name,
      description: meta.description,
      walletAddress: w.address,
      capabilities: DEFAULT_CAPABILITIES[w.role],
      agentId: existing?.agentId,
      agentURI: existing?.agentURI,
      registerTxHash: existing?.registerTxHash,
      registeredAt: existing?.registeredAt,
      historyRefs: existing?.historyRefs ?? [],
    });
  }
  const out = exportUiBundle();
  mkdirSync(resolve("data"), { recursive: true });
  writeFileSync(resolve("data/ui-profiles.json"), `${JSON.stringify(out, null, 2)}\n`);
  console.log(`Bootstrapped ${out.profiles.length} profiles → data/profiles.json`);
  console.log(`UI bundle → data/ui-profiles.json`);
}

async function register() {
  const roleFilter = argValue("--role") as WalletRole | undefined;
  const roles = roleFilter ? [roleFilter] : WALLET_ROLES;
  const failures: string[] = [];
  const rolesToRegister: WalletRole[] = [];

  for (const role of roles) {
    const existing = getProfile(role);
    if (existing?.agentId && !hasFlag("--force")) {
      console.log(`skip ${role}: already agent #${existing.agentId} (use --force to re-register)`);
    } else {
      rolesToRegister.push(role);
    }
  }

  if (rolesToRegister.length === 0) {
    writeFileSync(
      resolve("data/ui-profiles.json"),
      `${JSON.stringify(exportUiBundle(), null, 2)}\n`,
    );
    return;
  }

  const wallets = loadWalletBundle();

  for (const role of rolesToRegister) {
    const w = wallets.wallets.find((x) => x.role === role);
    if (!w) throw new Error(`Wallet missing for ${role}`);

    const existing = getProfile(role);
    console.log(`\nRegistering ${w.label} ${w.address} …`);
    try {
      const result = await registerAgentOnMonad({
        privateKey: w.privateKey,
        walletAddress: w.address,
        role,
      });

      const meta = DEFAULT_NAMES[role];
      const profile = profileFromRegistration({
        role,
        label: w.label,
        walletAddress: w.address,
        agentId: result.agentId,
        agentURI: result.agentURI,
        registerTxHash: result.txHash,
        capabilities: DEFAULT_CAPABILITIES[role],
        name: meta.name,
        description: meta.description,
        existing: existing ?? undefined,
      });
      upsertProfile(profile);

      console.log(`  agentId: #${result.agentId}`);
      console.log(`  tx: ${EXPLORER_TX_URL(result.txHash)}`);
      console.log(`  8004scan: ${SCAN8004_AGENT_URL(result.agentId)}`);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      console.log(`  FAILED: ${msg}`);
      failures.push(`${role}: ${msg}`);
    }
  }

  writeFileSync(
    resolve("data/ui-profiles.json"),
    `${JSON.stringify(exportUiBundle(), null, 2)}\n`,
  );
  console.log(`\nUpdated data/ui-profiles.json`);
  if (failures.length) {
    console.log(`\n${failures.length} registration(s) failed (usually 0 MON gas):`);
    for (const f of failures) console.log(`  - ${f}`);
    console.log(`Fund MON at https://faucet.monad.xyz then re-run: npm run phase3 -- register`);
  }
}

async function status() {
  const file = loadProfiles();
  console.log(`Network: ${file.caip2}`);
  console.log(`Identity: ${file.identityRegistry}`);
  console.log(`Reputation: ${file.reputationRegistry}`);
  console.log(`x402 facilitator (payments, separate from 8004): https://x402-facilitator.molandak.org\n`);

  for (const p of file.profiles) {
    console.log(`${p.label}`);
    console.log(`  wallet: ${p.walletAddress}`);
    console.log(`  capabilities: ${p.capabilities.join(", ")}`);
    if (p.agentId !== undefined) {
      console.log(`  ERC-8004 id: #${p.agentId}`);
      console.log(`  8004scan: ${SCAN8004_AGENT_URL(p.agentId)}`);
      try {
        const onchain = await readOnchainAgent(p.agentId);
        console.log(`  onchain wallet: ${onchain.agentWallet}`);
        console.log(`  owner: ${onchain.owner}`);
      } catch (e) {
        console.log(`  onchain read failed: ${e instanceof Error ? e.message : e}`);
      }
    } else {
      console.log(`  ERC-8004 id: (not registered)`);
    }
    console.log(`  history entries: ${p.historyRefs.length}`);
    console.log("");
  }
}

function history() {
  const role = (argValue("--role") ?? "agent") as WalletRole;
  const title = argValue("--title") ?? "Manual history entry";
  const kind = (argValue("--kind") ?? "note") as HistoryRef["kind"];
  const txHash = argValue("--tx") as `0x${string}` | undefined;
  const amountUsdc = argValue("--amount");

  const entry: HistoryRef = {
    id: `h-${Date.now()}`,
    kind,
    title,
    timestamp: new Date().toISOString(),
    txHash,
    amountUsdc,
  };
  const profile = appendHistory(role, entry);
  writeFileSync(
    resolve("data/ui-profiles.json"),
    `${JSON.stringify(exportUiBundle(), null, 2)}\n`,
  );
  console.log(`Appended to ${role}: ${title}`);
  console.log(`History count: ${profile.historyRefs.length}`);
}

async function main() {
  const command = process.argv[2] ?? "status";
  if (command === "help" || hasFlag("--help")) {
    usage();
    return;
  }

  switch (command) {
    case "bootstrap":
      await bootstrap();
      break;
    case "register":
      await register();
      break;
    case "status":
      await status();
      break;
    case "history":
      history();
      break;
    case "sync-history": {
      console.log("Syncing USDC transfers from Monad testnet…");
      const result = await syncUsdcHistory();
      writeFileSync(
        resolve("data/ui-profiles.json"),
        `${JSON.stringify(exportUiBundle(), null, 2)}\n`,
      );
      console.log(`Scanned ${result.scanned} relevant transfers; added ${result.added} history refs`);
      console.log("Updated data/ui-profiles.json");
      break;
    }
    case "export-ui":
      writeFileSync(
        resolve("data/ui-profiles.json"),
        `${JSON.stringify(exportUiBundle(), null, 2)}\n`,
      );
      console.log("Wrote data/ui-profiles.json");
      break;
    default:
      usage();
      throw new Error(`Unknown command: ${command}`);
  }
}

main().catch((err) => {
  console.error("\nERROR:", err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
