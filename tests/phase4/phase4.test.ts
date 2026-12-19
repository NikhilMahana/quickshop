import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  bidsToApi,
  createAuctionSession,
  discoverTopProducts,
  executeX402Checkout,
  type DiscoveredProduct,
} from "../../src/phases/phase4/index.js";

function product(
  id: string,
  priceCents: number,
  score: number,
): DiscoveredProduct {
  return {
    productId: id,
    title: `Laptop ${id}`,
    priceMinCents: priceCents,
    priceMaxCents: priceCents,
    currency: "USD",
    sellers: [
      {
        merchantName: `Merchant ${id}`,
        priceCents,
        currency: "USD",
        available: true,
      },
    ],
    sellerCount: 1,
    merchantCategoryCode: "5732",
    hardBudgetCents: 150_000,
    score,
    why: ["fixture"],
  };
}

describe("Phase 4 discovery and matching", () => {
  it("filters unavailable and over-budget UCP offers", async () => {
    const result = await discoverTopProducts({
      prompt: "find a laptop under $500",
      limit: 3,
      search: async () => ({
        totalCount: 1,
        products: [
          {
            id: "product-1",
            title: "Student Laptop",
            variants: [
              {
                id: "unavailable",
                price: { amount: 10_000, currency: "USD" },
                availability: { available: false },
                seller: { name: "Unavailable Merchant" },
              },
              {
                id: "eligible",
                price: { amount: 45_000, currency: "USD" },
                availability: { available: true },
                seller: { name: "Eligible Merchant" },
              },
              {
                id: "expensive",
                price: { amount: 60_000, currency: "USD" },
                availability: { available: true },
                seller: { name: "Expensive Merchant" },
              },
            ],
          },
        ],
      }),
    });
    assert.equal(result.products.length, 1);
    assert.equal(result.products[0]?.sellers.length, 1);
    assert.equal(result.products[0]?.sellers[0]?.merchantName, "Eligible Merchant");
    assert.equal(result.products[0]?.merchantCategoryCode, "5732");
    assert.equal(result.products[0]?.hardBudgetCents, 50_000);
  });

  it("falls back deterministically when live UCP is unavailable and allowFallback=true", async () => {
    const result = await discoverTopProducts({
      prompt: "running shoes under $50",
      allowFallback: true,
      search: async () => {
        throw new Error("network unreachable");
      },
    });
    assert.equal(result.source, "fallback-catalog");
    assert.ok(result.products.length >= 1);
    assert.ok(result.products.every((p) => (p.priceMinCents ?? Infinity) <= 5_000));
  });

  it("ranks by Net Human Cost before merchant incentive", () => {
    const session = createAuctionSession(
      [
        product("expensive", 145_000, 100),
        product("middle", 142_000, 90),
        product("cheapest", 135_000, 60),
      ],
      { startTimer: false, random: () => 0.5 },
    );
    const bids = bidsToApi(session).bids;
    assert.equal(bids[0]?.productId, "cheapest");
    assert.ok((bids[0]?.netHumanCostCents ?? Infinity) < (bids[1]?.netHumanCostCents ?? 0));
    assert.equal(bidsToApi(session).recommendedProductId, "cheapest");
  });

  it("does not let a larger merchant incentive override lower human cost", () => {
    const session = createAuctionSession(
      [
        product("lower-human-cost", 95_000, 80),
        product("higher-incentive", 120_000, 100),
      ],
      { startTimer: false, random: () => 0.5 },
    );
    const bids = bidsToApi(session).bids;
    const lowerCost = bids.find((bid) => bid.productId === "lower-human-cost")!;
    const higherIncentive = bids.find((bid) => bid.productId === "higher-incentive")!;
    assert.ok(higherIncentive.bidCents > lowerCost.bidCents);
    assert.ok(lowerCost.netHumanCostCents < higherIncentive.netHumanCostCents);
    assert.equal(bids[0]?.productId, "lower-human-cost");
  });

  it("splits each ad bid 60/40 between user cashback and agent reward", () => {
    const session = createAuctionSession([product("split", 500, 100)], {
      startTimer: false,
      random: () => 0.5,
    });
    const bid = bidsToApi(session).bids[0]!;
    assert.equal(bid.userCashbackCents, Math.floor(bid.bidCents * 0.6));
    assert.equal(bid.agentShareCents, bid.bidCents - bid.userCashbackCents);
    assert.equal(bid.userCashbackCents + bid.agentShareCents, bid.bidCents);
  });
});

describe("Phase 4 direct x402 v2 checkout", () => {
  it("settles exact USDC amount inside hard budget with zero card padding", async () => {
    const selected = createAuctionSession([product("selected", 142_000, 100)], {
      startTimer: false,
      random: () => 0.5,
    }).products[0]!;
    const result = await executeX402Checkout(selected, {
      authorizedCapacityCents: 150_000,
      now: () => new Date("2026-08-08T20:00:00.000Z"),
    });
    assert.equal(result.provider, "x402");
    assert.equal(result.x402Version, 2);
    assert.equal(result.network, "eip155:10143");
    assert.equal(result.hardCeilingCents, 150_000);
    assert.equal(result.exactCeilingEnforced, true);
    assert.equal(result.priceMicros, 1_420_000_000);
    assert.equal(result.merchantCategoryCode, "5732");
    assert.match(result.authorizationNonce, /^0x[0-9a-f]{64}$/);
    assert.match(result.settlementTxHash, /^0x[0-9a-f]{64}$/);
  });

  it("denies checkout when MCC is blocked or capacity is insufficient", async () => {
    const selected = createAuctionSession([product("blocked", 142_000, 100)], {
      startTimer: false,
      random: () => 0.5,
    }).products[0]!;
    await assert.rejects(
      executeX402Checkout(selected, {
        allowedMccs: ["5812"],
        now: () => new Date("2026-08-08T20:00:00.000Z"),
      }),
      /MCC_NOT_ALLOWED/,
    );
    await assert.rejects(
      executeX402Checkout(selected, {
        authorizedCapacityCents: 10_000,
        now: () => new Date("2026-08-08T20:00:00.000Z"),
      }),
      /EXCEEDS_DELEGATED_CAPACITY/,
    );
  });
});
