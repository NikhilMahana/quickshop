export { parseDiscoveryIntent } from "./intent.js";
export { discoverTopProducts } from "./discover.js";
export { searchCatalog, SHOPIFY_UCP_MCP, DEFAULT_AGENT_PROFILE } from "./ucp.js";
export { searchFallbackCatalog } from "./fallback-catalog.js";
export {
  createAuctionSession,
  getAuctionSession,
  selectAuctionProduct,
  selectBestAuctionProduct,
  bidsToApi,
  BID_CAP_RATIO,
  USER_CASHBACK_BASIS_POINTS,
  TICK_MS,
} from "./auction.js";
export { executeX402Checkout } from "./checkout.js";
export type {
  ParsedIntent,
  ShipTo,
  MerchantOffer,
  DiscoveredProduct,
  DiscoverResult,
} from "./types.js";
export type { BidApiRow, AuctionSession } from "./auction.js";
export type { X402CheckoutResult } from "./checkout.js";
