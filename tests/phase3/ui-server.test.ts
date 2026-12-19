import { createServer } from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { exportUiBundle } from "../../src/identity/index.js";

const UI_ROOT = resolve("ui");
let baseUrl = "";
let server: ReturnType<typeof createServer> | undefined;

beforeAll(async () => {
  server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (url.pathname === "/profiles.json") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(exportUiBundle()));
      return;
    }
    const path = url.pathname === "/" ? "/index.html" : url.pathname;
    const filePath = join(UI_ROOT, path);
    if (!filePath.startsWith(UI_ROOT) || !existsSync(filePath)) {
      res.writeHead(404).end("Not found");
      return;
    }
    res.writeHead(200).end(readFileSync(filePath));
  });

  await new Promise<void>((resolveListen) => {
    server!.listen(0, "127.0.0.1", () => resolveListen());
  });
  const addr = server.address();
  if (!addr || typeof addr === "string") throw new Error("no port");
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

afterAll(async () => {
  await new Promise<void>((resolveClose) => server?.close(() => resolveClose()));
});

describe("Phase 3 · UI server", () => {
  it("serves index + profiles.json with five registered agents", async () => {
    const index = await fetch(`${baseUrl}/`);
    expect(index.status).toBe(200);
    const html = await index.text();
    expect(html).toContain("ERC-8004");
    expect(html).toContain("wallet-rail");

    const profilesRes = await fetch(`${baseUrl}/profiles.json`);
    expect(profilesRes.status).toBe(200);
    const data = (await profilesRes.json()) as {
      profiles: Array<{ role: string; agentId?: number }>;
    };
    expect(data.profiles).toHaveLength(5);
    expect(data.profiles.every((p) => typeof p.agentId === "number")).toBe(true);
  });

  it("serves stylesheet", async () => {
    const res = await fetch(`${baseUrl}/styles.css`);
    expect(res.status).toBe(200);
    const css = await res.text();
    expect(css).toContain("#f5f5f5");
  });
});
