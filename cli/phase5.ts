#!/usr/bin/env node
import { readFileSync } from "node:fs";
import type { Hex } from "viem";
import {
  FileIncentiveClaimStore,
  createFacilitatorClient,
  processIncentiveClaim,
} from "../src/economics/index.js";

function argValue(flag: string): string | undefined {
  const index = process.argv.indexOf(flag);
  return index === -1 ? undefined : process.argv[index + 1];
}

function required(flag: string): string {
  const value = argValue(flag);
  if (!value) throw new Error(`${flag} is required`);
  return value;
}

function merchantPrivateKey(role: string): Hex {
  const variable = `${role.toUpperCase()}_WALLET_PRIVATE_KEY`;
  const value = process.env[variable] as Hex | undefined;
  if (!value) {
    throw new Error(`${variable} must be set locally; never pass private keys as CLI arguments`);
  }
  return value;
}

function usage() {
  console.log(`QuickShop — Merchant Incentive Claims (x402 v2)

Commands:
  claim   --input <incentive-claim.json> [--store <path>]
  status  --event <commerceEventId> [--store <path>]
`);
}

const command = process.argv[2];
if (!command || command === "help" || process.argv.includes("--help")) {
  usage();
  process.exit(0);
}

const store = new FileIncentiveClaimStore(argValue("--store"));

switch (command) {
  case "claim": {
    const input = JSON.parse(readFileSync(required("--input"), "utf8"));
    const result = await processIncentiveClaim(input, {
      verifyCheckoutSettlement: async (paymentId) => ({
        status: "CONFIRMED",
        reference: `x402-verified:${paymentId}`,
      }),
      merchantPrivateKey,
      facilitator: createFacilitatorClient(),
      store,
    });
    console.log(JSON.stringify(result, null, 2));
    break;
  }
  case "status": {
    const result = await store.get(required("--event"));
    if (!result) throw new Error("Incentive claim not found");
    console.log(JSON.stringify(result, null, 2));
    break;
  }
  default:
    usage();
    throw new Error(`Unknown command: ${command}`);
}
