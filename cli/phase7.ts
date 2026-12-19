#!/usr/bin/env node
import { existsSync, readFileSync } from "node:fs";
import type { Hex } from "viem";
import {
  FileReputationStore,
  publishReputationFeedback,
} from "../src/reputation/index.js";

function argValue(flag: string): string | undefined {
  const index = process.argv.indexOf(flag);
  return index === -1 ? undefined : process.argv[index + 1];
}

function required(flag: string): string {
  const value = argValue(flag);
  if (!value) throw new Error(`${flag} is required`);
  return value;
}

function publisherPrivateKey(): Hex {
  const fromEnvironment = process.env.REPUTATION_PUBLISHER_PRIVATE_KEY as
    | Hex
    | undefined;
  if (fromEnvironment) return fromEnvironment;
  if (existsSync(".cashback.deployer.json")) {
    return (JSON.parse(readFileSync(".cashback.deployer.json", "utf8")) as {
      privateKey: Hex;
    }).privateKey;
  }
  throw new Error(
    "No reputation publisher signer. Set REPUTATION_PUBLISHER_PRIVATE_KEY locally.",
  );
}

function usage() {
  console.log(`Phase 7 — Economic History and Reputation

Commands:
  ingest   --receipt <commerce-receipt.json> [--store <path>]
  metrics  --agent <agentId> [--store <path>]
  publish  --event <receiptHash> [--store <path>]
`);
}

const command = process.argv[2];
if (!command || command === "help" || process.argv.includes("--help")) {
  usage();
  process.exit(0);
}

const store = new FileReputationStore(argValue("--store"));

switch (command) {
  case "ingest": {
    const receipt = JSON.parse(readFileSync(required("--receipt"), "utf8"));
    console.log(JSON.stringify(store.ingest(receipt), null, 2));
    break;
  }
  case "metrics": {
    console.log(JSON.stringify(store.metrics(Number(required("--agent"))), null, 2));
    break;
  }
  case "publish": {
    const eventId = required("--event");
    const event = store.event(eventId);
    if (!event) throw new Error(`Unknown reputation event: ${eventId}`);
    const existing = store.publication(eventId);
    if (existing) {
      console.log(JSON.stringify(existing, null, 2));
      break;
    }
    const metrics = store.metrics(event.agentId);
    const transactionHash = await publishReputationFeedback({
      event,
      metrics,
      privateKey: publisherPrivateKey(),
    });
    console.log(
      JSON.stringify(
        store.markPublished({
          eventId,
          transactionHash,
          publishedAt: new Date().toISOString(),
        }),
        null,
        2,
      ),
    );
    break;
  }
  default:
    usage();
    throw new Error(`Unknown command: ${command}`);
}