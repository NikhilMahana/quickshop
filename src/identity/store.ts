import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import type { AgentProfile, HistoryRef, ProfilesFile } from "./types.js";
import {
  MONAD_TESTNET_IDENTITY_REGISTRY,
  MONAD_TESTNET_REPUTATION_REGISTRY,
  MONAD_TESTNET_CAIP2,
} from "./constants.js";
import type { WalletRole } from "../wallets/types.js";

export const PROFILES_FILE = "data/profiles.json";
export const HISTORY_FILE = "data/history.json";

export function profilesPath(cwd = process.cwd()) {
  return resolve(cwd, PROFILES_FILE);
}

export function loadProfiles(filePath = profilesPath()): ProfilesFile {
  if (!existsSync(filePath)) {
    return {
      network: "monad-testnet",
      caip2: MONAD_TESTNET_CAIP2,
      identityRegistry: MONAD_TESTNET_IDENTITY_REGISTRY,
      reputationRegistry: MONAD_TESTNET_REPUTATION_REGISTRY,
      updatedAt: new Date().toISOString(),
      profiles: [],
    };
  }
  return JSON.parse(readFileSync(filePath, "utf8")) as ProfilesFile;
}

export function saveProfiles(file: ProfilesFile, filePath = profilesPath()) {
  mkdirSync(dirname(filePath), { recursive: true });
  file.updatedAt = new Date().toISOString();
  writeFileSync(filePath, `${JSON.stringify(file, null, 2)}\n`);
}

export function upsertProfile(profile: AgentProfile, filePath = profilesPath()) {
  const file = loadProfiles(filePath);
  const idx = file.profiles.findIndex((p) => p.role === profile.role);
  if (idx === -1) file.profiles.push(profile);
  else file.profiles[idx] = profile;
  saveProfiles(file, filePath);
  return file;
}

export function getProfile(role: WalletRole, filePath = profilesPath()) {
  return loadProfiles(filePath).profiles.find((p) => p.role === role);
}

export function appendHistory(
  role: WalletRole,
  entry: HistoryRef,
  filePath = profilesPath(),
) {
  const file = loadProfiles(filePath);
  const profile = file.profiles.find((p) => p.role === role);
  if (!profile) {
    throw new Error(`No profile for role ${role}. Run: npm run phase3 -- register`);
  }
  profile.historyRefs = [entry, ...profile.historyRefs];
  saveProfiles(file, filePath);
  return profile;
}

/** Public JSON for the Phase 3 UI (no secrets). */
export function exportUiBundle(filePath = profilesPath()) {
  const file = loadProfiles(filePath);
  return {
    ...file,
    note: "ERC-8004 identity on Monad testnet. x402 facilitator is separate (payment rail).",
    x402FacilitatorHint: "https://x402-facilitator.molandak.org",
  };
}
