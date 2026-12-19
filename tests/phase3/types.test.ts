import { describe, expect, it } from "vitest";
import {
  AGENT_REGISTRY_CAIP10,
  DEFAULT_CAPABILITIES,
  DEFAULT_NAMES,
  agentUriFromCard,
  buildAgentCard,
} from "../../src/identity/index.js";

const WA1 = "0x74882c29b00c0b427D2f901adA897DcCa850b219" as const;

describe("Phase 3 · agent card / capabilities", () => {
  it("builds commerce-agent card with full Wa1 capability set", () => {
    const card = buildAgentCard({
      name: DEFAULT_NAMES.agent.name,
      description: DEFAULT_NAMES.agent.description,
      walletAddress: WA1,
      role: "agent",
      capabilities: DEFAULT_CAPABILITIES.agent,
      agentId: 1810,
    });

    expect(card.type).toContain("eip-8004");
    expect(card.role).toBe("commerce-agent");
    expect(card.x402Support).toBe(true);
    expect(card.supportedTrust).toEqual(["reputation"]);
    expect(card.capabilities).toEqual([
      "x402-checkout",
      "x402-payments",
      "commerce-orchestration",
      "guardrail-aware-spend",
      "offer-matching",
      "cashback-vault",
    ]);
    expect(card.services.map((s) => s.name)).toEqual([
      "commerce-orchestrator",
      "x402-checkout",
      "x402-receive",
    ]);
    expect(card.registrations).toEqual([
      { agentId: 1810, agentRegistry: AGENT_REGISTRY_CAIP10 },
    ]);
  });

  it("builds merchant card with payout capabilities and empty registrations pre-id", () => {
    const card = buildAgentCard({
      name: DEFAULT_NAMES.merchant1.name,
      description: DEFAULT_NAMES.merchant1.description,
      walletAddress: "0x9997E385078F995E03db9F615035DfBf9192315f",
      role: "merchant1",
      capabilities: DEFAULT_CAPABILITIES.merchant1,
    });

    expect(card.role).toBe("merchant");
    expect(card.registrations).toEqual([]);
    expect(card.capabilities).toContain("merchant-payout");
    expect(card.capabilities).toContain("usdc-settlement");
    expect(card.services.some((s) => s.name === "x402-pay")).toBe(true);
  });

  it("encodes/decodes agentURI as data:application/json;base64", () => {
    const card = buildAgentCard({
      name: "t",
      description: "d",
      walletAddress: WA1,
      role: "agent",
      capabilities: DEFAULT_CAPABILITIES.agent,
      agentId: 42,
    });
    const uri = agentUriFromCard(card);
    expect(uri.startsWith("data:application/json;base64,")).toBe(true);
    const json = Buffer.from(uri.split(",")[1]!, "base64").toString("utf8");
    const parsed = JSON.parse(json);
    expect(parsed.agentId ?? parsed.registrations[0].agentId).toBeDefined();
    expect(parsed.walletAddress).toBe(WA1);
    expect(parsed.capabilities).toEqual(DEFAULT_CAPABILITIES.agent);
  });

  it("assigns distinct default names for all five roles", () => {
    const names = Object.values(DEFAULT_NAMES).map((n) => n.name);
    expect(new Set(names).size).toBe(5);
  });
});
