import assert from "node:assert/strict";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { after, before, describe, it } from "node:test";
import type { AddressInfo } from "node:net";
import { createAppServer } from "./server.js";

const server = createAppServer();
let baseUrl = "";

before(async () => {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  server.close();
  await once(server, "close");
});

async function run(scenario: "success" | "denial") {
  const response = await fetch(`${baseUrl}/api/run`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ scenario }),
  });
  assert.equal(response.status, 200);
  return response.json() as Promise<{
    status: string;
    mode: string;
    receiptHash?: string;
    runId: string;
    stages: Array<{ id: string; status: string }>;
  }>;
}

describe("Phase 11 transaction workspace", () => {
  it("returns eight complete stages for success", async () => {
    const result = await run("success");
    assert.equal(result.status, "COMPLETED");
    assert.equal(result.mode, "demo");
    assert.equal(result.stages.length, 8);
    assert.ok(result.stages.every((stage) => stage.status === "complete"));
    assert.match(result.receiptHash ?? "", /^0x[0-9a-f]{64}$/);
  });

  it("replays the same scenario idempotently", async () => {
    const first = await run("success");
    const replay = await run("success");
    assert.equal(replay.runId, first.runId);
    assert.equal(replay.receiptHash, first.receiptHash);
  });

  it("stops safely and blocks financial stages for hard denial", async () => {
    const result = await run("denial");
    assert.equal(result.status, "DENIED");
    assert.equal(result.stages.find((stage) => stage.id === "guardrails")?.status, "denied");
    assert.equal(result.stages.find((stage) => stage.id === "x402")?.status, "blocked");
    assert.equal(result.receiptHash, undefined);
  });

  it("serves one workspace with CSP and all expected stage labels", async () => {
    const response = await fetch(`${baseUrl}/`);
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-security-policy") ?? "", /default-src 'self'/);
    const html = await response.text();
    assert.match(html, /x402 Transaction Workspace/);
    const app = readFileSync("ui-app/app.js", "utf8");
    for (const stage of ["identity", "intent", "offers", "guardrails", "authorization", "x402", "payout", "reputation"]) {
      assert.match(app, new RegExp(`\\b${stage}\\b`));
    }
  });

  it("rejects unknown fields, wrong content type, oversized bodies, and traversal", async () => {
    const unknown = await fetch(`${baseUrl}/api/run`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ scenario: "success", privateKey: "blocked" }),
    });
    assert.equal(unknown.status, 400);

    const contentType = await fetch(`${baseUrl}/api/run`, {
      method: "POST",
      body: JSON.stringify({ scenario: "success" }),
    });
    assert.equal(contentType.status, 415);

    const oversized = await fetch(`${baseUrl}/api/run`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ scenario: "success", padding: "x".repeat(40_000) }),
    });
    assert.equal(oversized.status, 413);

    const traversal = await fetch(`${baseUrl}/..%2fpackage.json`);
    assert.equal(traversal.status, 404);
  });
});