#!/usr/bin/env node
/**
 * QuickShop Unified Demo UI — Shopify UCP + x402 v2 + Guardrails + Cashback + ERC-8004
 *
 *   npm run demo   → http://localhost:5176
 *
 * Endpoints:
 *   POST /api/discover         Live Shopify UCP search (with offline fallback)
 *   GET  /api/bids?sessionId=  Live merchant attention auction (60/40 cashback split)
 *   POST /api/x402/challenge   Real HTTP 402 Payment Required handshake (x402 v2)
 *   POST /api/x402/settle      Guardrail-checked EIP-3009 USDC settlement
 *   GET  /api/health
 */
import { createServer } from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import {
  discoverTopProducts,
  createAuctionSession,
  getAuctionSession,
  selectAuctionProduct,
  bidsToApi,
  executeX402Checkout,
} from "../src/phases/phase4/index.js";
import {
  buildPaymentRequiredChallenge,
  centsToUsdcMicros,
  createLocalX402Facilitator,
} from "../src/x402/index.js";

const PORT = Number(process.env.PORT ?? process.env.DEMO_UI_PORT ?? 5176);
const UI_ROOT = resolve(process.cwd(), "ui-demo");
const demoFacilitator = createLocalX402Facilitator();

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
};

function sendJson(
  res: import("node:http").ServerResponse,
  status: number,
  data: unknown,
  extraHeaders: Record<string, string> = {},
) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...extraHeaders,
  });
  res.end(JSON.stringify(data, null, 2));
}

async function readBody(req: import("node:http").IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString("utf8");
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://localhost:${PORT}`);

  if (url.pathname === "/api/discover" && req.method === "POST") {
    try {
      const raw = await readBody(req);
      const body = JSON.parse(raw || "{}") as {
        prompt?: string;
        address?: string;
        limit?: number;
      };
      const prompt = (body.prompt ?? "").trim();
      if (!prompt) {
        sendJson(res, 400, { error: "prompt is required" });
        return;
      }
      const result = await discoverTopProducts({
        prompt,
        address: body.address?.trim() || undefined,
        limit: body.limit ?? 5,
        allowFallback: true,
      });
      const auction = createAuctionSession(result.products);
      sendJson(res, 200, {
        ...result,
        sessionId: auction.id,
        bids: bidsToApi(auction),
      });
    } catch (e) {
      sendJson(res, 500, { error: e instanceof Error ? e.message : String(e) });
    }
    return;
  }

  if (url.pathname === "/api/bids" && req.method === "GET") {
    const sessionId = url.searchParams.get("sessionId")?.trim();
    if (!sessionId) {
      sendJson(res, 400, { error: "sessionId is required" });
      return;
    }
    const session = getAuctionSession(sessionId);
    if (!session) {
      sendJson(res, 404, { error: "auction session not found" });
      return;
    }
    sendJson(res, 200, bidsToApi(session));
    return;
  }

  if (url.pathname === "/api/x402/challenge" && req.method === "POST") {
    try {
      const body = JSON.parse((await readBody(req)) || "{}") as {
        sessionId?: string;
        productId?: string;
      };
      const session = body.sessionId ? getAuctionSession(body.sessionId) : undefined;
      const product = session?.products.find((p) => p.productId === body.productId);
      if (!product) {
        sendJson(res, 404, { error: "product not found in auction session" });
        return;
      }
      const priceCents = Math.max(1, Number(product.priceMinCents) || 1);
      const { challenge, headerValue } = buildPaymentRequiredChallenge({
        orderId: `qs_${product.productId}_${priceCents}`,
        title: product.title,
        priceCents,
        hardCeilingCents: product.hardBudgetCents ?? priceCents,
        merchantAddress: "0x9997E385078F995E03db9F615035DfBf9192315f",
        merchantCategoryCode: product.merchantCategoryCode,
        cashbackMicros: centsToUsdcMicros(product.userCashbackCents),
        agentShareMicros: centsToUsdcMicros(product.agentShareCents),
      });
      // Real HTTP 402 Payment Required response with standard x402 v2 header
      sendJson(res, 402, challenge, { "PAYMENT-REQUIRED": headerValue });
    } catch (e) {
      sendJson(res, 400, { error: e instanceof Error ? e.message : String(e) });
    }
    return;
  }

  if (url.pathname === "/api/x402/settle" && req.method === "POST") {
    try {
      const body = JSON.parse((await readBody(req)) || "{}") as {
        sessionId?: string;
        productId?: string;
      };
      const session = body.sessionId ? getAuctionSession(body.sessionId) : undefined;
      if (!session || !body.productId) {
        sendJson(res, 404, { error: "auction session or productId missing" });
        return;
      }
      const product = selectAuctionProduct(session, body.productId);
      if (!product) {
        sendJson(res, 404, { error: "product not found in session" });
        return;
      }
      const checkout = await executeX402Checkout(product, {
        facilitator: demoFacilitator,
      });
      sendJson(res, 200, {
        ...checkout,
        mode: "local-x402-facilitator",
        bids: bidsToApi(session),
      });
    } catch (e) {
      sendJson(res, 400, { error: e instanceof Error ? e.message : String(e) });
    }
    return;
  }

  if (url.pathname === "/api/health") {
    sendJson(res, 200, {
      ok: true,
      app: "quickshop",
      rail: "x402-v2",
      network: "eip155:10143",
    });
    return;
  }

  // Static file serving
  const rel = url.pathname === "/" ? "index.html" : url.pathname.replace(/^\/+/, "");
  const filePath = resolve(UI_ROOT, rel);
  if (!filePath.startsWith(`${UI_ROOT}/`) || !existsSync(filePath)) {
    res.writeHead(404).end("Not found");
    return;
  }
  const body = readFileSync(filePath);
  res.writeHead(200, {
    "Content-Type": MIME[extname(filePath)] ?? "application/octet-stream",
    "Cache-Control": "no-store",
  });
  res.end(body);
});

server.listen(PORT, () => {
  console.log(`\n  QuickShop Demo UI (Shopify UCP + x402 v2 + ERC-8004) → http://localhost:${PORT}\n`);
});
