#!/usr/bin/env node
/**
 * Tiny static server for Phase 3 agent profile UI.
 * Serves ui/ and injects /profiles.json from data/ui-profiles.json
 *
 *   npm run ui
 */
import { createServer } from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import { exportUiBundle } from "../src/identity/index.js";

const PORT = Number(process.env.UI_PORT ?? 5173);
const UI_ROOT = resolve(process.cwd(), "ui");

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
};

const server = createServer((req, res) => {
  const url = new URL(req.url ?? "/", `http://localhost:${PORT}`);

  if (url.pathname === "/profiles.json" || url.pathname === "/api/profiles") {
    const data = exportUiBundle();
    res.writeHead(200, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    });
    res.end(JSON.stringify(data, null, 2));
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
  console.log(`Phase 3 agent UI → http://localhost:${PORT}`);
  console.log(`Profiles API     → http://localhost:${PORT}/profiles.json`);
});
