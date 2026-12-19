import { describe, expect, it } from "vitest";
import {
  profileFromRegistration,
  recordTransferHistory,
  upsertProfile,
  getProfile,
} from "../../src/identity/index.js";
import { tempProfilesPath } from "../helpers/temp.js";

describe("Phase 3 · registration + transfer history", () => {
  it("profileFromRegistration attaches erc8004 history ref", () => {
    const profile = profileFromRegistration({
      role: "agent",
      label: "Wa1 (agent)",
      walletAddress: "0x74882c29b00c0b427D2f901adA897DcCa850b219",
      agentId: 1810,
      agentURI: "data:application/json;base64,e30=",
      registerTxHash:
        "0xb3cb444e0215301295f463f319d33c8eb60139d3ec75dc9a214f7502f162d7bf",
      capabilities: ["x402-payments"],
      name: "Midnight Commerce Agent",
      description: "d",
    });

    expect(profile.agentId).toBe(1810);
    expect(profile.historyRefs).toHaveLength(1);
    expect(profile.historyRefs[0]!.kind).toBe("erc8004-register");
    expect(profile.historyRefs[0]!.title).toContain("#1810");
    expect(profile.historyRefs[0]!.meta?.registry).toMatch(/eip155:10143/);
  });

  it("preserves prior history when re-registering metadata", () => {
    const existing = profileFromRegistration({
      role: "merchant1",
      label: "Wm1",
      walletAddress: "0x9997E385078F995E03db9F615035DfBf9192315f",
      agentId: 1,
      agentURI: "data:application/json;base64,e30=",
      registerTxHash: ("0x" + "11".repeat(32)) as `0x${string}`,
      capabilities: ["merchant-payout"],
      name: "M",
      description: "d",
    });
    existing.historyRefs.unshift({
      id: "prior",
      kind: "note",
      title: "prior",
      timestamp: "2026-01-01T00:00:00.000Z",
    });

    const next = profileFromRegistration({
      role: "merchant1",
      label: "Wm1",
      walletAddress: "0x9997E385078F995E03db9F615035DfBf9192315f",
      agentId: 1811,
      agentURI: "data:application/json;base64,e30=",
      registerTxHash: ("0x" + "22".repeat(32)) as `0x${string}`,
      capabilities: ["merchant-payout"],
      name: "M",
      description: "d",
      existing,
    });

    expect(next.historyRefs.map((h) => h.id)).toContain("prior");
    expect(next.historyRefs.some((h) => h.title.includes("#1811"))).toBe(true);
  });

  it("recordTransferHistory writes both sides", () => {
    const path = tempProfilesPath();
    for (const role of ["agent", "merchant1"] as const) {
      upsertProfile(
        {
          role,
          label: role,
          name: role,
          description: "d",
          walletAddress:
            role === "agent"
              ? "0x74882c29b00c0b427D2f901adA897DcCa850b219"
              : "0x9997E385078F995E03db9F615035DfBf9192315f",
          capabilities: ["x402-payments"],
          historyRefs: [],
        },
        path,
      );
    }

    const tx = ("0x" + "ab".repeat(32)) as `0x${string}`;
    recordTransferHistory({
      fromRole: "merchant1",
      toRole: "agent",
      amountUsdc: "0.1",
      txHash: tx,
      filePath: path,
    });

    const agent = getProfile("agent", path)!;
    const m1 = getProfile("merchant1", path)!;
    expect(agent.historyRefs[0]!.kind).toBe("usdc-transfer");
    expect(agent.historyRefs[0]!.title).toContain("Received 0.1");
    expect(m1.historyRefs[0]!.title).toContain("Sent 0.1");
    expect(agent.historyRefs[0]!.txHash).toBe(tx);
  });

  it("rejects agent-to-merchant transfers as commerce incentive history", () => {
    expect(() =>
      recordTransferHistory({
        fromRole: "agent",
        toRole: "merchant1",
        amountUsdc: "0.1",
        txHash: ("0x" + "ef".repeat(32)) as `0x${string}`,
      }),
    ).toThrow(/merchant-to-agent/);
  });

  it("recordTransferHistory is a no-op when profiles missing", () => {
    const path = tempProfilesPath();
    expect(() =>
      recordTransferHistory({
        fromRole: "merchant1",
        toRole: "agent",
        amountUsdc: "1",
        txHash: ("0x" + "cd".repeat(32)) as `0x${string}`,
        filePath: path,
      }),
    ).not.toThrow();
  });
});
