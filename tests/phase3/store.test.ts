import { describe, expect, it } from "vitest";
import {
  appendHistory,
  exportUiBundle,
  getProfile,
  loadProfiles,
  upsertProfile,
} from "../../src/identity/index.js";
import { tempProfilesPath } from "../helpers/temp.js";

function seedAgent(path: string) {
  upsertProfile(
    {
      role: "agent",
      label: "Wa1 (agent)",
      name: "Midnight Commerce Agent",
      description: "test",
      walletAddress: "0x74882c29b00c0b427D2f901adA897DcCa850b219",
      capabilities: ["x402-payments"],
      historyRefs: [],
    },
    path,
  );
}

describe("Phase 3 · profile store", () => {
  it("returns empty file shape when missing", () => {
    const path = tempProfilesPath();
    const file = loadProfiles(path);
    expect(file.network).toBe("monad-testnet");
    expect(file.caip2).toBe("eip155:10143");
    expect(file.profiles).toEqual([]);
    expect(file.identityRegistry).toMatch(/^0x/i);
  });

  it("upserts by role and preserves sibling profiles", () => {
    const path = tempProfilesPath();
    seedAgent(path);
    upsertProfile(
      {
        role: "merchant1",
        label: "Wm1",
        name: "M1",
        description: "d",
        walletAddress: "0x9997E385078F995E03db9F615035DfBf9192315f",
        capabilities: ["merchant-payout"],
        historyRefs: [],
      },
      path,
    );
    upsertProfile(
      {
        role: "agent",
        label: "Wa1 (agent)",
        name: "Midnight Commerce Agent",
        description: "updated",
        walletAddress: "0x74882c29b00c0b427D2f901adA897DcCa850b219",
        capabilities: ["x402-payments", "offer-matching"],
        agentId: 1810,
        historyRefs: [],
      },
      path,
    );

    const file = loadProfiles(path);
    expect(file.profiles).toHaveLength(2);
    expect(getProfile("agent", path)?.description).toBe("updated");
    expect(getProfile("agent", path)?.agentId).toBe(1810);
    expect(getProfile("merchant1", path)?.name).toBe("M1");
  });

  it("prepends history and rejects missing profile", () => {
    const path = tempProfilesPath();
    seedAgent(path);
    appendHistory(
      "agent",
      {
        id: "h1",
        kind: "note",
        title: "hello",
        timestamp: new Date().toISOString(),
      },
      path,
    );
    appendHistory(
      "agent",
      {
        id: "h2",
        kind: "usdc-transfer",
        title: "Sent 1",
        timestamp: new Date().toISOString(),
        amountUsdc: "1",
      },
      path,
    );

    const history = getProfile("agent", path)!.historyRefs;
    expect(history[0]!.id).toBe("h2");
    expect(history).toHaveLength(2);

    expect(() =>
      appendHistory(
        "merchant4",
        {
          id: "x",
          kind: "note",
          title: "nope",
          timestamp: new Date().toISOString(),
        },
        path,
      ),
    ).toThrow(/No profile for role merchant4/);
  });

  it("exportUiBundle includes facilitator note and no secrets", () => {
    const path = tempProfilesPath();
    seedAgent(path);
    const bundle = exportUiBundle(path);
    expect(bundle.x402FacilitatorHint).toContain("molandak");
    expect(bundle.note.toLowerCase()).toContain("facilitator");
    expect(JSON.stringify(bundle)).not.toMatch(/privateKey|0x[a-f0-9]{64}/i);
  });
});
