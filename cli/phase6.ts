#!/usr/bin/env node
import { readFileSync } from "node:fs";
import {
  FileReceiptStore,
  receiptOutcomeSchema,
} from "../src/receipts/index.js";

function argValue(flag: string): string | undefined {
  const index = process.argv.indexOf(flag);
  return index === -1 ? undefined : process.argv[index + 1];
}

function required(flag: string): string {
  const value = argValue(flag);
  if (!value) throw new Error(`${flag} is required`);
  return value;
}

function usage() {
  console.log(`Phase 6 — Commerce Receipts

Commands:
  build       --input <receipt-input.json> [--store <path>]
  show        --event <commerceEventId> [--store <path>]
  history     --event <commerceEventId> [--store <path>]
  transition  --event <id> --outcome <outcome> --ref <hash>
              --timestamp <ISO-8601> [--reason <completionReason>] [--store <path>]
`);
}

const command = process.argv[2];
if (!command || command === "help" || process.argv.includes("--help")) {
  usage();
  process.exit(0);
}

const store = new FileReceiptStore(argValue("--store"));

switch (command) {
  case "build": {
    const input = JSON.parse(readFileSync(required("--input"), "utf8"));
    console.log(JSON.stringify(store.create(input), null, 2));
    break;
  }
  case "show": {
    const receipt = store.get(required("--event"));
    if (!receipt) throw new Error("Receipt not found");
    console.log(JSON.stringify(receipt, null, 2));
    break;
  }
  case "history": {
    console.log(JSON.stringify(store.history(required("--event")), null, 2));
    break;
  }
  case "transition": {
    const receipt = store.transition(required("--event"), {
      outcome: receiptOutcomeSchema.parse(required("--outcome")),
      paymentRefHash: required("--ref"),
      completionReason: argValue("--reason"),
      timestamp: required("--timestamp"),
    });
    console.log(JSON.stringify(receipt, null, 2));
    break;
  }
  default:
    usage();
    throw new Error(`Unknown command: ${command}`);
}