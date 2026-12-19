import { spawnSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

function runPhase3(...args: string[]) {
  return spawnSync("npx", ["tsx", "cli/phase3.ts", ...args], {
    cwd: resolve("."),
    encoding: "utf8",
    env: process.env,
  });
}

describe("Phase 3 · CLI + UI data smoke", () => {
  it("status exits 0 and prints all five wallets", () => {
    const r = runPhase3("status");
    expect(r.status, r.stderr || r.stdout).toBe(0);
    expect(r.stdout).toContain("Wa1 (agent)");
    expect(r.stdout).toContain("Wm1 (merchant 1)");
    expect(r.stdout).toContain("Wm2 (merchant 2)");
    expect(r.stdout).toContain("Wm3 (merchant 3)");
    expect(r.stdout).toContain("Wm4 (merchant 4)");
    expect(r.stdout).toMatch(/ERC-8004 id: #1810/);
    expect(r.stdout).toContain("x402 facilitator");
  });

  it("export-ui writes ui-profiles.json with required fields", () => {
    const r = runPhase3("export-ui");
    expect(r.status, r.stderr || r.stdout).toBe(0);
    const path = resolve("data/ui-profiles.json");
    expect(existsSync(path)).toBe(true);
    const bundle = JSON.parse(readFileSync(path, "utf8")) as {
      profiles: Array<{
        role: string;
        walletAddress: string;
        capabilities: string[];
        agentId?: number;
        historyRefs: unknown[];
      }>;
      x402FacilitatorHint?: string;
      identityRegistry: string;
    };
    expect(bundle.profiles).toHaveLength(5);
    expect(bundle.x402FacilitatorHint).toBeTruthy();
    expect(bundle.identityRegistry.toLowerCase()).toBe(
      "0x8004a818bfb912233c491871b3d84c89a494bd9e",
    );
    for (const p of bundle.profiles) {
      expect(p.walletAddress).toMatch(/^0x[a-fA-F0-9]{40}$/);
      expect(p.capabilities.length).toBeGreaterThan(0);
      expect(typeof p.agentId).toBe("number");
      expect(Array.isArray(p.historyRefs)).toBe(true);
    }
  });

  it("bootstrap is idempotent and keeps agentIds", () => {
    const before = JSON.parse(readFileSync(resolve("data/profiles.json"), "utf8"));
    const r = runPhase3("bootstrap");
    expect(r.status, r.stderr || r.stdout).toBe(0);
    const after = JSON.parse(readFileSync(resolve("data/profiles.json"), "utf8"));
    expect(after.profiles).toHaveLength(5);
    for (const p of before.profiles) {
      const q = after.profiles.find((x: { role: string }) => x.role === p.role);
      expect(q.agentId).toBe(p.agentId);
    }
  });

  it("register without --force skips already-registered agent", () => {
    const r = runPhase3("register", "--role", "agent");
    expect(r.status, r.stderr || r.stdout).toBe(0);
    expect(r.stdout).toMatch(/skip agent: already agent #1810/i);
  });

  it("unknown command fails", () => {
    const r = runPhase3("not-a-real-command");
    expect(r.status).not.toBe(0);
  });

  it("UI assets exist and match ACP light aesthetic tokens", () => {
    const css = readFileSync(resolve("ui/styles.css"), "utf8");
    const html = readFileSync(resolve("ui/index.html"), "utf8");
    expect(html).toContain("DM+Mono");
    expect(css).toContain("--bg: #f5f5f5");
    expect(css).toContain("--mono:");
    expect(css).not.toMatch(/purple|#7c3aed/i);
  });
});
