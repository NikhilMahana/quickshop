import type { DiscoveredProduct } from "./types.js";

export const START_BID_RATIOS = [0.01, 0.0125, 0.015, 0.0175, 0.02] as const;
export const BID_CAP_RATIO = 0.03;
export const BID_STEP_RATIO = 0.0025;
export const TICK_MS = 1600;
export const USER_CASHBACK_BASIS_POINTS = 6000;

export type AuctionProduct = DiscoveredProduct & {
  bidRatio: number;
  bidCents: number;
  maxBidCents: number;
  /** Agent attention bid in USDC (6-decimal string-friendly number). */
  bidUsdc: number;
  userCashbackCents: number;
  agentShareCents: number;
  netHumanCostCents: number;
};

export type AuctionSession = {
  id: string;
  createdAt: number;
  updatedAt: number;
  status: "live" | "capped" | "selected" | "stopped";
  selectedProductId?: string;
  products: AuctionProduct[];
  tick: number;
  timer?: ReturnType<typeof setInterval>;
  random: () => number;
};

export type BidApiRow = {
  productId: string;
  title: string;
  rank: number;
  priceCents: number;
  priceUsdc: number;
  /** Attention bid the agent receives (USDC). */
  bidUsdc: number;
  bidCents: number;
  userCashbackCents: number;
  agentShareCents: number;
  netHumanCostCents: number;
  capped: boolean;
  imageUrl?: string;
  merchantName?: string;
  checkoutUrl?: string;
  currency: string;
};

const sessions = new Map<string, AuctionSession>();

function priceCentsOf(p: { priceMinCents?: number }): number {
  return Math.max(1, Number(p.priceMinCents) || 1);
}

function centsToUsdc(cents: number): number {
  return Number((cents / 100).toFixed(6));
}

function clampRatio(ratio: number): number {
  return Math.min(BID_CAP_RATIO, Math.max(0, ratio));
}

function syncBid(p: AuctionProduct): void {
  p.bidRatio = clampRatio(p.bidRatio);
  p.bidCents = Math.max(1, Math.round(priceCentsOf(p) * p.bidRatio));
  p.maxBidCents = Math.max(1, Math.round(priceCentsOf(p) * BID_CAP_RATIO));
  p.bidUsdc = centsToUsdc(p.bidCents);
  p.userCashbackCents = Math.floor(
    (p.bidCents * USER_CASHBACK_BASIS_POINTS) / 10_000,
  );
  p.agentShareCents = p.bidCents - p.userCashbackCents;
  p.netHumanCostCents = priceCentsOf(p) - p.userCashbackCents;
}

function sortProducts(products: AuctionProduct[]): void {
  products.sort(
    (a, b) =>
      a.netHumanCostCents - b.netHumanCostCents ||
      b.score - a.score ||
      b.agentShareCents - a.agentShareCents ||
      a.productId.localeCompare(b.productId),
  );
}

function allCapped(session: AuctionSession): boolean {
  return session.products.every((p) => p.bidRatio >= BID_CAP_RATIO - 1e-9);
}

function clearTimer(session: AuctionSession): void {
  if (session.timer) {
    clearInterval(session.timer);
    session.timer = undefined;
  }
}

function auctionTick(session: AuctionSession): void {
  if (session.status !== "live") return;
  session.tick += 1;

  const raisable = session.products.filter((p) => p.bidRatio < BID_CAP_RATIO - 1e-9);
  if (!raisable.length) {
    session.status = "capped";
    clearTimer(session);
    session.updatedAt = Date.now();
    return;
  }

  const raisers = new Set<AuctionProduct>();
  const n = Math.min(2, raisable.length);
  while (raisers.size < n) {
    raisers.add(raisable[Math.floor(session.random() * raisable.length)]!);
  }
  for (const p of raisers) {
    const steps = session.random() < 0.35 ? 2 : 1;
    p.bidRatio = clampRatio(p.bidRatio + BID_STEP_RATIO * steps);
    syncBid(p);
  }

  if (session.tick % 4 === 0) {
    const sorted = [...session.products].sort((a, b) => a.bidRatio - b.bidRatio);
    const p = sorted[Math.floor(session.random() * Math.min(3, sorted.length))];
    if (p && p.bidRatio < BID_CAP_RATIO) {
      p.bidRatio = clampRatio(p.bidRatio + BID_STEP_RATIO * 3);
      syncBid(p);
    }
  }

  sortProducts(session.products);
  session.updatedAt = Date.now();

  if (allCapped(session)) {
    session.status = "capped";
    clearTimer(session);
  }
}

export function createAuctionSession(
  products: DiscoveredProduct[],
  options: { startTimer?: boolean; random?: () => number } = {},
): AuctionSession {
  const random = options.random ?? Math.random;
  const id = `auc_${Date.now().toString(36)}_${random().toString(36).slice(2, 8)}`;
  const rows: AuctionProduct[] = products.map((prod, i) => {
    const row: AuctionProduct = {
      ...prod,
      bidRatio: clampRatio(START_BID_RATIOS[i] ?? 0.01),
      bidCents: 0,
      maxBidCents: 0,
      bidUsdc: 0,
      userCashbackCents: 0,
      agentShareCents: 0,
      netHumanCostCents: 0,
    };
    syncBid(row);
    return row;
  });
  sortProducts(rows);

  const session: AuctionSession = {
    id,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    status: "live",
    products: rows,
    tick: 0,
    random,
  };

  if (options.startTimer !== false) {
    session.timer = setInterval(() => auctionTick(session), TICK_MS);
  }
  sessions.set(id, session);

  // prune old sessions (keep last ~30)
  if (sessions.size > 30) {
    const oldest = [...sessions.values()].sort((a, b) => a.createdAt - b.createdAt)[0];
    if (oldest) {
      clearTimer(oldest);
      sessions.delete(oldest.id);
    }
  }

  return session;
}

export function selectBestAuctionProduct(
  session: AuctionSession,
): AuctionProduct | undefined {
  const recommended = session.products[0];
  return recommended ? selectAuctionProduct(session, recommended.productId) : undefined;
}

export function getAuctionSession(id: string): AuctionSession | undefined {
  return sessions.get(id);
}

export function stopAuction(session: AuctionSession, status: AuctionSession["status"] = "stopped"): void {
  if (session.status === "live") {
    session.status = status;
  } else if (status === "selected") {
    session.status = "selected";
  }
  clearTimer(session);
  session.updatedAt = Date.now();
}

export function selectAuctionProduct(
  session: AuctionSession,
  productId: string,
): AuctionProduct | undefined {
  const product = session.products.find((p) => p.productId === productId);
  if (!product) return undefined;
  session.selectedProductId = productId;
  stopAuction(session, "selected");
  return product;
}

export function bidsToApi(session: AuctionSession): {
  sessionId: string;
  status: AuctionSession["status"];
  selectedProductId?: string;
  recommendedProductId?: string;
  currency: "USDC";
  bids: BidApiRow[];
  updatedAt: number;
} {
  return {
    sessionId: session.id,
    status: session.status,
    selectedProductId: session.selectedProductId,
    recommendedProductId: session.products[0]?.productId,
    currency: "USDC",
    updatedAt: session.updatedAt,
    bids: session.products.map((p, i) => {
      const seller = p.sellers?.[0];
      return {
        productId: p.productId,
        title: p.title,
        rank: i + 1,
        priceCents: priceCentsOf(p),
        priceUsdc: centsToUsdc(priceCentsOf(p)),
        bidUsdc: p.bidUsdc,
        bidCents: p.bidCents,
        userCashbackCents: p.userCashbackCents,
        agentShareCents: p.agentShareCents,
        netHumanCostCents: p.netHumanCostCents,
        capped: p.bidRatio >= BID_CAP_RATIO - 1e-9,
        imageUrl: p.imageUrl,
        merchantName: seller?.merchantName,
        checkoutUrl: seller?.checkoutUrl,
        currency: p.currency || "USD",
      };
    }),
  };
}
