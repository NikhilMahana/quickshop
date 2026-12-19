#!/usr/bin/env node
import { createAppServer } from "../src/app/server.js";

const port = Number(process.env.APP_PORT ?? 5175);
createAppServer().listen(port, () => {
  console.log(`midnightx402 transaction workspace → http://localhost:${port}`);
  console.log("Demo mode: local x402 facilitator — no live Monad funds move from this UI");
});