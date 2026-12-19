#!/usr/bin/env node
/**
 * Phase 4 discovery UI — Shopify UCP search + demo bids + direct x402 v2 checkout
 *
 *   npm run ui:phase4   → http://localhost:5174
 *   npm run ui          → Phase 3 identity UI on 5173
 *
 * APIs:
 *   POST /api/discover
 *   GET  /api/bids?sessionId=…
 *   POST /api/checkout  { sessionId, productId }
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

const PORT = Number(process.env.PHASE4_UI_PORT ?? 5174);
const UI_ROOT = resolve(process.cwd(), "ui-phase4");

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
};

function sendJson(res: import("node:http").ServerResponse, status: number, data: unknown) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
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
      });
      const auction = createAuctionSession(result.products);
      sendJson(res, 200, {
        ...result,
        sessionId: auction.id,
        bids: bidsToApi(auction),
      });
    } catch (e) {
      sendJson(res, 500, {
        error: e instanceof Error ? e.message : String(e),
      });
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

  if (url.pathname === "/api/checkout" && req.method === "POST") {
    try {
      const raw = await readBody(req);
      const body = JSON.parse(raw || "{}") as {
        sessionId?: string;
        productId?: string;
      };
      const sessionId = body.sessionId?.trim();
      const productId = body.productId?.trim();
      if (!sessionId || !productId) {
        sendJson(res, 400, { error: "sessionId and productId are required" });
        return;
      }
      const session = getAuctionSession(sessionId);
      if (!session) {
        sendJson(res, 404, { error: "auction session not found" });
        return;
      }
      const recommended = session.products[0];
      if (!recommended || recommended.productId !== productId) {
        sendJson(res, 409, {
          error: "Only the current human-first recommendation can be checked out",
          recommendedProductId: recommended?.productId,
        });
        return;
      }
      const product = selectAuctionProduct(session, productId);
      if (!product) {
        sendJson(res, 404, { error: "product not found in session" });
        return;
      }
      const checkout = await executeX402Checkout(product);
      sendJson(res, 200, {
        ...checkout,
        bids: bidsToApi(session),
      });
    } catch (e) {
      sendJson(res, 500, {
        error: e instanceof Error ? e.message : String(e),
      });
    }
    return;
  }

  if (url.pathname === "/api/health") {
    sendJson(res, 200, {
      ok: true,
      phase: 4,
      layer: "shopify-ucp",
      endpoints: ["/api/discover", "/api/bids", "/api/checkout"],
    });
    return;
  }

  let path = url.pathname === "/" ? "/index.html" : url.pathname;
  const filePath = join(UI_ROOT, path);
  if (!filePath.startsWith(UI_ROOT) || !existsSync(filePath)) {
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
  console.log(`Phase 4 discovery UI → http://localhost:${PORT}`);
  console.log(`API POST /api/discover`);
  console.log(`API GET  /api/bids?sessionId=…  (bidUsdc for agent)`);
  console.log(`API POST /api/checkout           (x402 v2 exact settlement)`);
  console.log(`Phase 3 identity UI  → http://localhost:5173 (npm run ui)`);
});
