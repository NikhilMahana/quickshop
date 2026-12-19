import assert from "node:assert/strict";
import { it } from "node:test";
import { parseDiscoveryIntent } from "../../src/phases/phase4/intent.js";
import { searchCatalog } from "../../src/phases/phase4/ucp.js";

it("sends Shopify UCP structured budget and shipping filters", async () => {
  const originalFetch = globalThis.fetch;
  let requestBody: Record<string, unknown> | undefined;
  globalThis.fetch = async (_input, init) => {
    requestBody = JSON.parse(String(init?.body));
    return new Response(
      JSON.stringify({
        result: {
          structuredContent: {
            products: [],
            pagination: { total_count: 0 },
          },
        },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  };
  try {
    await searchCatalog({
      parsed: parseDiscoveryIntent(
        "find a laptop under $1500",
        "New York, NY 10001, US",
      ),
      limit: 3,
    });
  } finally {
    globalThis.fetch = originalFetch;
  }

  const params = requestBody?.params as {
    arguments: { catalog: Record<string, unknown> };
  };
  const catalog = params.arguments.catalog as {
    filters: { price: { max: number }; ships_to: { country: string; region: string } };
    pagination: { limit: number };
  };
  assert.equal(catalog.filters.price.max, 150_000);
  assert.equal(catalog.filters.ships_to.country, "US");
  assert.equal(catalog.filters.ships_to.region, "NY");
  assert.equal(catalog.pagination.limit, 3);
});