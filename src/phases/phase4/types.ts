export type ShipTo = {
  country: string;
  region?: string;
  postalCode?: string;
  label?: string;
};

export type ParsedIntent = {
  raw: string;
  query: string;
  intent: string;
  shipTo: ShipTo;
  maxPriceCents?: number;
};

export type MerchantOffer = {
  merchantName: string;
  merchantDomain?: string;
  merchantUrl?: string;
  priceCents: number;
  currency: string;
  variantId?: string;
  variantTitle?: string;
  checkoutUrl?: string;
  available: boolean;
};

export type DiscoveredProduct = {
  productId: string;
  title: string;
  description?: string;
  imageUrl?: string;
  priceMinCents?: number;
  priceMaxCents?: number;
  currency: string;
  sellers: MerchantOffer[];
  sellerCount: number;
  merchantCategoryCode: string;
  hardBudgetCents?: number;
  score: number;
  why: string[];
};

export type DiscoverResult = {
  parsed: ParsedIntent;
  products: DiscoveredProduct[];
  note: string;
  source: "shopify-ucp-global" | "fallback-catalog";
  tookMs: number;
};
