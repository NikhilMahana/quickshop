import type { ParsedIntent } from "./types.js";
import type { UcpProduct } from "./ucp.js";

const CATALOG_TEMPLATES: Array<{ keywords: string[]; products: UcpProduct[] }> = [
  {
    keywords: ["chocolate", "candy", "cocoa", "sweet", "snack"],
    products: [
      {
        id: "qs-choc-1",
        title: "Single-Origin Dark Chocolate Bar 72%",
        description: { plain: "Bean-to-bar organic dark chocolate crafted in small batches." },
        price_range: { min: { amount: 650, currency: "USD" } },
        variants: [{ id: "v1", price: { amount: 650, currency: "USD" }, availability: { available: true }, seller: { name: "Dandelion Craft", domain: "dandelioncraft.example" } }],
      },
      {
        id: "qs-choc-2",
        title: "Sea Salt Caramel Truffle Box (6pc)",
        description: { plain: "Artisan dark chocolate truffles with flaky Pacific sea salt." },
        price_range: { min: { amount: 890, currency: "USD" } },
        variants: [{ id: "v2", price: { amount: 890, currency: "USD" }, availability: { available: true }, seller: { name: "Cacao Guild", domain: "cacaoguild.example" } }],
      },
      {
        id: "qs-choc-3",
        title: "Roasted Almond Milk Chocolate Slab",
        description: { plain: "Creamy milk chocolate studded with roasted California almonds." },
        price_range: { min: { amount: 550, currency: "USD" } },
        variants: [{ id: "v3", price: { amount: 550, currency: "USD" }, availability: { available: true }, seller: { name: "Mission Cocoa", domain: "missioncocoa.example" } }],
      },
      {
        id: "qs-choc-4",
        title: "Hazelnut Praline Mini Tasting Pack",
        description: { plain: "Four mini bars featuring Piedmont hazelnut praline filling." },
        price_range: { min: { amount: 795, currency: "USD" } },
        variants: [{ id: "v4", price: { amount: 795, currency: "USD" }, availability: { available: true }, seller: { name: "Hudson Sweets", domain: "hudsonsweets.example" } }],
      },
    ],
  },
  {
    keywords: ["shoe", "running", "sneaker", "runner"],
    products: [
      {
        id: "qs-shoe-1",
        title: "Velocity Knit Running Shoe",
        description: { plain: "Lightweight breathable road runner with responsive foam midsole." },
        price_range: { min: { amount: 4400, currency: "USD" } },
        variants: [{ id: "vs1", price: { amount: 4400, currency: "USD" }, availability: { available: true }, seller: { name: "Stride Lab", domain: "stridelab.example" } }],
      },
      {
        id: "qs-shoe-2",
        title: "CloudStep Daily Trainer",
        description: { plain: "Cushioned everyday running shoe with durable rubber outsole." },
        price_range: { min: { amount: 4800, currency: "USD" } },
        variants: [{ id: "vs2", price: { amount: 4800, currency: "USD" }, availability: { available: true }, seller: { name: "Metro Athletics", domain: "metroathletics.example" } }],
      },
      {
        id: "qs-shoe-3",
        title: "Tempo Air Mesh Runner",
        description: { plain: "Breathable mesh trainer ideal for 5K runs and gym workouts." },
        price_range: { min: { amount: 4150, currency: "USD" } },
        variants: [{ id: "vs3", price: { amount: 4150, currency: "USD" }, availability: { available: true }, seller: { name: "Pace Outfitters", domain: "paceoutfitters.example" } }],
      },
      {
        id: "qs-shoe-4",
        title: "TrailLite Everyday Running Sneaker",
        description: { plain: "High-traction sneaker built for city streets and light trails." },
        price_range: { min: { amount: 4650, currency: "USD" } },
        variants: [{ id: "vs4", price: { amount: 4650, currency: "USD" }, availability: { available: true }, seller: { name: "Summit Goods", domain: "summitgoods.example" } }],
      },
    ],
  },
  {
    keywords: ["charger", "usb", "cable", "type c", "type-c", "adapter"],
    products: [
      {
        id: "qs-chg-1",
        title: "65W GaN USB-C Fast Wall Charger",
        description: { plain: "Compact foldable GaN charger compatible with phones and laptops." },
        price_range: { min: { amount: 1799, currency: "USD" } },
        variants: [{ id: "vc1", price: { amount: 1799, currency: "USD" }, availability: { available: true }, seller: { name: "VoltSupply", domain: "voltsupply.example" } }],
      },
      {
        id: "qs-chg-2",
        title: "30W USB-C PD Mini Adapter + Cable",
        description: { plain: "Pocket-sized fast charger with braided 6ft USB-C cable." },
        price_range: { min: { amount: 1495, currency: "USD" } },
        variants: [{ id: "vc2", price: { amount: 1495, currency: "USD" }, availability: { available: true }, seller: { name: "ChargeHub", domain: "chargehub.example" } }],
      },
      {
        id: "qs-chg-3",
        title: "Dual-Port 45W USB-C Travel Charger",
        description: { plain: "Charge two devices simultaneously with smart power distribution." },
        price_range: { min: { amount: 1850, currency: "USD" } },
        variants: [{ id: "vc3", price: { amount: 1850, currency: "USD" }, availability: { available: true }, seller: { name: "NomadTech", domain: "nomadtech.example" } }],
      },
      {
        id: "qs-chg-4",
        title: "20W Compact USB-C Cube Charger",
        description: { plain: "Minimal everyday fast charger with UL-certified surge protection." },
        price_range: { min: { amount: 1199, currency: "USD" } },
        variants: [{ id: "vc4", price: { amount: 1199, currency: "USD" }, availability: { available: true }, seller: { name: "ByteCraft", domain: "bytecraft.example" } }],
      },
    ],
  },
];

/**
 * Deterministic offline fallback catalog matching Shopify UCP schema.
 * Used only when the live Shopify UCP endpoint is unreachable during local demos.
 */
export function searchFallbackCatalog(parsed: ParsedIntent): { products: UcpProduct[]; totalCount: number } {
  const q = parsed.query.toLowerCase();
  const matched = CATALOG_TEMPLATES.find((t) => t.keywords.some((k) => q.includes(k)));
  if (matched) {
    return { products: matched.products, totalCount: matched.products.length };
  }
  const budget = parsed.maxPriceCents ?? 10_000;
  const generic: UcpProduct[] = [
    {
      id: "qs-gen-1",
      title: `${parsed.query} — Essential Edition`,
      description: { plain: `Top-rated ${parsed.query} available for instant x402 checkout.` },
      variants: [{ id: "vg1", price: { amount: Math.max(100, Math.floor(budget * 0.72)), currency: "USD" }, availability: { available: true }, seller: { name: "Scholar Systems", domain: "scholarsystems.example" } }],
    },
    {
      id: "qs-gen-2",
      title: `${parsed.query} — Value Series`,
      description: { plain: `Lowest-price ${parsed.query} verified under user budget.` },
      variants: [{ id: "vg2", price: { amount: Math.max(100, Math.floor(budget * 0.65)), currency: "USD" }, availability: { available: true }, seller: { name: "Degree Devices", domain: "degreedevices.example" } }],
    },
    {
      id: "qs-gen-3",
      title: `${parsed.query} — Pro Bundle`,
      description: { plain: `Enhanced ${parsed.query} bundle with extended merchant warranty.` },
      variants: [{ id: "vg3", price: { amount: Math.max(100, Math.floor(budget * 0.88)), currency: "USD" }, availability: { available: true }, seller: { name: "Union Goods", domain: "uniongoods.example" } }],
    },
    {
      id: "qs-gen-4",
      title: `${parsed.query} — Everyday Pick`,
      description: { plain: `Reliable everyday ${parsed.query} with fast US shipping.` },
      variants: [{ id: "vg4", price: { amount: Math.max(100, Math.floor(budget * 0.79)), currency: "USD" }, availability: { available: true }, seller: { name: "Mercer Supply", domain: "mercersupply.example" } }],
    },
  ];
  return { products: generic, totalCount: generic.length };
}
