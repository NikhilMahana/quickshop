import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseDiscoveryIntent } from "../../src/phases/phase4/intent.js";

describe("Phase 4 · intent NLP", () => {
  it("strips order phrasing and keeps product query", () => {
    const p = parseDiscoveryIntent("I want to order coffee packs under $50", "Austin, TX 78701, US");
    assert.match(p.query.toLowerCase(), /coffee/);
    assert.equal(p.maxPriceCents, 5000);
    assert.equal(p.shipTo.country, "US");
    assert.equal(p.shipTo.region, "TX");
    assert.equal(p.shipTo.postalCode, "78701");
  });

  it("defaults ship-to US when address omitted", () => {
    const p = parseDiscoveryIntent("find a water bottle");
    assert.match(p.query.toLowerCase(), /water/);
    assert.equal(p.shipTo.country, "US");
  });
});
