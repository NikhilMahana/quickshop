import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { extname, resolve } from "node:path";
import { z } from "zod";
import { InMemoryOrchestratorStore, runCommerceOrchestrator } from "../orchestrator/index.js";
import { assertNoSensitiveFields } from "../hardening/index.js";
import { centsToUsdcMicros, deterministicX402Nonce } from "../x402/index.js";
import { DEMO_SCENARIOS } from "./scenarios.js";

const runRequestSchema = z.object({ scenario: z.enum(["success", "denial"]) }).strict();
const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
};

async function jsonBody(request: IncomingMessage, maxBytes = 32_768) {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = Buffer.from(chunk);
    size += buffer.length;
    if (size > maxBytes) throw new Error("REQUEST_TOO_LARGE");
    chunks.push(buffer);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
}

function sendJson(response: ServerResponse, status: number, data: unknown) {
  assertNoSensitiveFields(data);
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
  });
  response.end(JSON.stringify(data));
}

export function createAppServer(options: { uiRoot?: string } = {}) {
  const uiRoot = resolve(options.uiRoot ?? "ui-app");
  const store = new InMemoryOrchestratorStore();
  return createServer(async (request, response) => {
    try {
      const url = new URL(request.url ?? "/", "http://localhost");
      if (url.pathname === "/api/meta" && request.method === "GET") {
        sendJson(response, 200, {
          app: "quickshop",
          mode: "demo",
          rail: "x402-v2",
          network: "eip155:10143",
          agentId: 1810,
          stages: 8,
          scenarios: ["success", "denial"],
        });
        return;
      }
      if (url.pathname === "/api/run" && request.method === "POST") {
        if (!request.headers["content-type"]?.startsWith("application/json")) {
          sendJson(response, 415, { error: "CONTENT_TYPE_REQUIRED" });
          return;
        }
        const body = runRequestSchema.parse(await jsonBody(request));
        const input = DEMO_SCENARIOS[body.scenario];
        const result = await runCommerceOrchestrator(input, {
          store,
          providerSecrets: {
            "budget-provider": "demo-budget-secret",
            "merchant-provider": "demo-merchant-secret",
            "domain-provider": "demo-domain-secret",
          },
          executeX402: async (ord) => ({
            paymentId: `x402_${ord.intent.intentId.slice(0, 8)}`,
            paymentRefHash: `0x${"4".repeat(64)}`,
            authorizationNonce: deterministicX402Nonce(ord.intent.intentId),
            network: "eip155:10143",
            x402Version: 2,
            exactAmountMicros: centsToUsdcMicros(ord.selectedOffer.priceCents),
            authorizationStatus: "authorized",
            settlementStatus: "settled",
            facilitatorRef: "local-demo-facilitator",
          }),
          settleIncentive: async () => ({
            transactionHash: `0x${"5".repeat(64)}`,
            grossIncentiveMicros: input.selectedOffer.incentiveAmountMicros,
            cashbackMicros: input.selectedOffer.cashbackMicros,
            agentShareMicros: input.selectedOffer.agentShareMicros,
            realizedCashbackMicros: input.selectedOffer.cashbackMicros,
          }),
        });
        sendJson(response, 200, { ...result, mode: "demo" });
        return;
      }
      if (url.pathname.startsWith("/api/")) {
        sendJson(response, 404, { error: "NOT_FOUND" });
        return;
      }
      const relative = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
      const filePath = resolve(uiRoot, relative);
      if (!filePath.startsWith(`${uiRoot}/`) || !existsSync(filePath)) {
        response.writeHead(404).end("Not found");
        return;
      }
      response.writeHead(200, {
        "Content-Type": MIME[extname(filePath)] ?? "application/octet-stream",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY",
        "Referrer-Policy": "no-referrer",
        "Content-Security-Policy": "default-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'",
      });
      response.end(readFileSync(filePath));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      sendJson(response, message === "REQUEST_TOO_LARGE" ? 413 : 400, { error: message });
    }
  }).setTimeout(15_000);
}
