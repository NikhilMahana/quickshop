import { parseDiscoveryIntent } from "./intent.js";
import { searchFallbackCatalog } from "./fallback-catalog.js";
import { searchCatalog } from "./ucp.js";
import type {
  DiscoverResult,
  DiscoveredProduct,
  MerchantOffer,
  ParsedIntent,
} from "./types.js";
import type { UcpProduct } from "./ucp.js";

function plainDescription(p: UcpProduct): string | undefined {
  return p.description?.plain || stripHtml(p.description?.html);
}

function stripHtml(html?: string): string | undefined {
  if (!html) return undefined;
  return html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

function mapProduct(p: UcpProduct, parsed: ParsedIntent): DiscoveredProduct | null {
  if (!p.id || !p.title) return null;

  const sellersMap = new Map<string, MerchantOffer>();
  for (const v of p.variants ?? []) {
    if (v.availability?.available === false) continue;
    const seller = v.seller;
    const key = (seller?.domain || seller?.id || seller?.name || "unknown").toLowerCase();
    const priceCents = v.price?.amount;
    if (priceCents == null) continue;
    const existing = sellersMap.get(key);
    if (existing && existing.priceCents <= priceCents) continue;
    sellersMap.set(key, {
      merchantName: seller?.name || key,
      merchantDomain: seller?.domain,
      merchantUrl: seller?.url,
      priceCents,
      currency: v.price?.currency || "USD",
      variantId: v.id,
      variantTitle: v.title,
      checkoutUrl: v.checkout_url,
      available: true,
    });
  }

  let sellers = [...sellersMap.values()].sort((a, b) => a.priceCents - b.priceCents);
  if (sellers.length === 0 && p.price_range?.min?.amount != null) {
    sellers = [
      {
        merchantName: "Shopify merchant",
        priceCents: p.price_range.min.amount,
        currency: p.price_range.min.currency || "USD",
        available: true,
      },
    ];
  }
  if (sellers.length === 0) return null;

  if (parsed.maxPriceCents != null) {
    sellers = sellers.filter((s) => s.priceCents <= parsed.maxPriceCents!);
    if (sellers.length === 0) return null;
  }

  const priceMin = sellers[0]!.priceCents;
  const priceMax = sellers[sellers.length - 1]!.priceCents;
  const imageUrl = p.media?.find((m) => m.url)?.url;
  const tokens = tokenize(parsed.query);
  const hay = `${p.title} ${plainDescription(p) ?? ""}`.toLowerCase();
  const overlap = tokens.filter((t) => hay.includes(t)).length;

  const why: string[] = [];
  if (overlap > 0) why.push(`matches ${overlap}/${tokens.length} intent terms`);
  if (sellers.length > 1) why.push(`${sellers.length} merchants for this product`);
  why.push(`from ${sellers[0]!.merchantName} at ${formatMoney(sellers[0]!.priceCents, sellers[0]!.currency)}`);
  if (parsed.maxPriceCents != null) {
    why.push(`within budget $${(parsed.maxPriceCents / 100).toFixed(2)}`);
  }
  why.push(`ships to ${parsed.shipTo.country}${parsed.shipTo.region ? `/${parsed.shipTo.region}` : ""}`);

  // Higher score = better. Prefer multi-seller, keyword overlap, lower price.
  const score =
    sellers.length * 40 +
    overlap * 25 +
    Math.max(0, 40 - Math.floor(sellers[0]!.priceCents / 500));

  return {
    productId: p.id,
    title: p.title,
    description: plainDescription(p)?.slice(0, 220),
    imageUrl,
    priceMinCents: priceMin,
    priceMaxCents: priceMax,
    currency: sellers[0]!.currency,
    sellers,
    sellerCount: sellers.length,
    merchantCategoryCode: merchantCategoryCode(parsed.query),
    hardBudgetCents: parsed.maxPriceCents,
    score,
    why,
  };
}

function merchantCategoryCode(query: string): string {
  const normalized = query.toLowerCase();
  if (/laptop|computer|electronics|tablet|monitor/.test(normalized)) return "5732";
  if (/book|textbook/.test(normalized)) return "5942";
  if (/coffee|food|meal|restaurant/.test(normalized)) return "5812";
  if (/hotel|lodging/.test(normalized)) return "7011";
  return "5399";
}

function tokenize(q: string): string[] {
  return q
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 2);
}

function formatMoney(cents: number, currency: string): string {
  return `${currency} ${(cents / 100).toFixed(2)}`;
}

/**
 * Phase 4 discovery: NLP intent → Shopify UCP search → top N ranked products.
 * Prefers multi-merchant offerings when UCP returns them; otherwise top products
 * across different merchants matching the intent.
 */
export async function discoverTopProducts(input: {
  prompt: string;
  address?: string;
  limit?: number;
  search?: typeof searchCatalog;
  allowFallback?: boolean;
}): Promise<DiscoverResult> {
  const started = Date.now();
  const parsed = parseDiscoveryIntent(input.prompt, input.address);
  const limit = Math.min(10, Math.max(1, input.limit ?? 5));

  let raw: UcpProduct[];
  let totalCount: number | undefined;
  let source: DiscoverResult["source"] = "shopify-ucp-global";

  try {
    const res = await (input.search ?? searchCatalog)({
      parsed,
      limit: Math.max(20, limit * 3),
    });
    raw = res.products;
    totalCount = res.totalCount;
  } catch (err) {
    if (!input.allowFallback) throw err;
    const fb = searchFallbackCatalog(parsed);
    raw = fb.products;
    totalCount = fb.totalCount;
    source = "fallback-catalog";
  }

  const mapped = raw
    .map((p) => mapProduct(p, parsed))
    .filter((p): p is DiscoveredProduct => p != null)
    .sort((a, b) => b.score - a.score || (a.priceMinCents ?? 0) - (b.priceMinCents ?? 0));

  // Diversify merchants in top N when products are single-seller
  const picked: DiscoveredProduct[] = [];
  const usedMerchants = new Set<string>();

  const primaryOf = (p: DiscoveredProduct) =>
    (p.sellers[0]?.merchantDomain || p.sellers[0]?.merchantName || "").toLowerCase();

  // Pass 1: unique merchants (or multi-seller products)
  for (const p of mapped) {
    if (picked.length >= limit) break;
    const primary = primaryOf(p);
    if (p.sellerCount === 1 && primary && usedMerchants.has(primary)) continue;
    picked.push(p);
    if (primary) usedMerchants.add(primary);
  }
  // Pass 2: fill remaining by score
  for (const p of mapped) {
    if (picked.length >= limit) break;
    if (!picked.includes(p)) picked.push(p);
  }

  const multi = picked.filter((p) => p.sellerCount > 1).length;
  const note =
    source === "fallback-catalog"
      ? `Live Shopify UCP unreachable; serving ${picked.length} schema-compatible fallback offers for demo continuity.`
      : multi > 0
        ? `Shopify UCP returned ${raw.length} products (~${totalCount ?? "?"} total). ${multi} of top ${picked.length} have multiple sellers.`
        : `Shopify UCP returned ${raw.length} products (~${totalCount ?? "?"} total). Top ${picked.length} are best intent matches across different merchants (same-SKU multi-seller clusters were rare for this query).`;

  return {
    parsed,
    products: picked.slice(0, limit),
    note,
    source,
    tookMs: Date.now() - started,
  };
}
