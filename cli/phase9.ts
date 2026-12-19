#!/usr/bin/env node
import { existsSync, readFileSync } from "node:fs";
import type { Abi, Address, Hex } from "viem";
import {
  publishAgentCapacity,
  publishCommerceReceipt,
} from "../src/onchain/index.js";

function argValue(flag: string): string | undefined {
  const index = process.argv.indexOf(flag);
  return index === -1 ? undefined : process.argv[index + 1];
}

function required(flag: string): string {
  const value = argValue(flag);
  if (!value) throw new Error(`${flag} is required`);
  return value;
}

function privateKey(): Hex {
  const fromEnvironment = process.env.PHASE9_OPERATOR_PRIVATE_KEY as Hex | undefined;
  if (fromEnvironment) return fromEnvironment;
  if (existsSync(".cashback.deployer.json")) {
    return (JSON.parse(readFileSync(".cashback.deployer.json", "utf8")) as {
      privateKey: Hex;
    }).privateKey;
  }
  throw new Error("No Phase 9 operator signer is available locally");
}

function artifact(name: string) {
  return JSON.parse(readFileSync(`artifacts/${name}.json`, "utf8")) as { abi: Abi };
}

const deployment = JSON.parse(readFileSync("data/phase9-deployment.json", "utf8")) as {
  commerceReceiptRegistry: { address: Address };
  agentCapacityRegistry: { address: Address };
};

function usage() {
  console.log(`Phase 9 — Monad Registries

Commands:
  receipt  --input <commerce-receipt.json>
  capacity --input <capacity-evaluation.json> --revision <number>
`);
}

const command = process.argv[2];
if (!command || command === "help" || process.argv.includes("--help")) {
  usage();
  process.exit(0);
}

switch (command) {
  case "receipt": {
    const receipt = JSON.parse(readFileSync(required("--input"), "utf8"));
    const transactionHash = await publishCommerceReceipt({
      receipt,
      registry: deployment.commerceReceiptRegistry.address,
      abi: artifact("CommerceReceiptRegistry").abi,
      privateKey: privateKey(),
    });
    console.log(JSON.stringify({ transactionHash }, null, 2));
    break;
  }
  case "capacity": {
    const evaluation = JSON.parse(readFileSync(required("--input"), "utf8"));
    const transactionHash = await publishAgentCapacity({
      evaluation,
      revision: Number(required("--revision")),
      registry: deployment.agentCapacityRegistry.address,
      abi: artifact("AgentCapacityRegistry").abi,
      privateKey: privateKey(),
    });
    console.log(JSON.stringify({ transactionHash }, null, 2));
    break;
  }
  default:
    usage();
    throw new Error(`Unknown command: ${command}`);
}