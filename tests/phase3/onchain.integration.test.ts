import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { readOnchainAgent, SCAN8004_AGENT_URL } from "../../src/identity/index.js";

type PublicWallet = {
  role: string;
  label: string;
  address: `0x${string}`;
};

type LocalProfile = {
  role: string;
  walletAddress: `0x${string}`;
  agentId?: number;
  capabilities: string[];
  historyRefs: unknown[];
};

const EXPECTED: Record<string, number> = {
  agent: 1810,
  merchant1: 1811,
  merchant2: 1813,
  merchant3: 1812,
  merchant4: 1814,
};

async function sleep(ms: number) {
  await new Promise((r) => setTimeout(r, ms));
}

async function readWithRetry(agentId: number, attempts = 5) {
  let last: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await readOnchainAgent(agentId);
    } catch (e) {
      last = e;
      const msg = e instanceof Error ? e.message : String(e);
      if (!/limited|rate|429/i.test(msg) || i === attempts - 1) throw e;
      await sleep(400 * (i + 1));
    }
  }
  throw last;
}

describe("Phase 3 · on-chain ERC-8004 (Monad testnet)", () => {
  const wallets = JSON.parse(
    readFileSync(resolve("data/wallets.public.json"), "utf8"),
  ).wallets as PublicWallet[];

  const profiles = JSON.parse(readFileSync(resolve("data/profiles.json"), "utf8"))
    .profiles as LocalProfile[];

  it("local profiles cover Wa1 + Wm1–4 with agentIds", () => {
    expect(profiles).toHaveLength(5);
    for (const role of Object.keys(EXPECTED)) {
      const p = profiles.find((x) => x.role === role);
      expect(p, role).toBeTruthy();
      expect(p!.agentId).toBe(EXPECTED[role]);
      expect(p!.capabilities.length).toBeGreaterThan(0);
      expect(p!.historyRefs.length).toBeGreaterThan(0);
    }
  });

  it("local wallet addresses match public wallet file", () => {
    for (const p of profiles) {
      const w = wallets.find((x) => x.role === p.role);
      expect(w?.address.toLowerCase()).toBe(p.walletAddress.toLowerCase());
    }
  });

  it("all five agents are owned by matching wallets on-chain", async () => {
    for (const [role, agentId] of Object.entries(EXPECTED)) {
      await sleep(250);
      const wallet = wallets.find((w) => w.role === role)!;
      const onchain = await readWithRetry(agentId);
      expect(onchain.owner.toLowerCase(), role).toBe(wallet.address.toLowerCase());
      expect(onchain.agentWallet.toLowerCase(), role).toBe(wallet.address.toLowerCase());
      expect(onchain.tokenURI.length).toBeGreaterThan(20);
      expect(SCAN8004_AGENT_URL(agentId)).toContain(String(agentId));
    }
  }, 120_000);

  it("Wa1 on-chain tokenURI decodes to agent card with capabilities", async () => {
    await sleep(300);
    const onchain = await readWithRetry(1810);
    expect(onchain.tokenURI.startsWith("data:application/json;base64,")).toBe(true);
    const json = Buffer.from(onchain.tokenURI.split(",")[1]!, "base64").toString("utf8");
    const card = JSON.parse(json) as {
      capabilities?: string[];
      x402Support?: boolean;
      walletAddress?: string;
      role?: string;
    };
    expect(card.x402Support).toBe(true);
    expect(card.role).toBe("commerce-agent");
    expect(card.walletAddress?.toLowerCase()).toBe(
      wallets.find((w) => w.role === "agent")!.address.toLowerCase(),
    );
    expect(card.capabilities).toEqual(
      expect.arrayContaining([
        "x402-payments",
        "commerce-orchestration",
      ]),
    );
  }, 60_000);

  it("rejects nonsense agentId with a clear failure", async () => {
    await sleep(300);
    await expect(readOnchainAgent(9_999_999_999)).rejects.toThrow();
  }, 30_000);
});
