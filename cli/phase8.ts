#!/usr/bin/env node
import {
  FileCapacityStore,
  evaluateCapacity,
  toX401Authorization,
} from "../src/capacity/index.js";
import { FileReputationStore } from "../src/reputation/store.js";

function argValue(flag: string): string | undefined {
  const index = process.argv.indexOf(flag);
  return index === -1 ? undefined : process.argv[index + 1];
}

function requiredNumber(flag: string): number {
  const value = Number(argValue(flag));
  if (!Number.isFinite(value)) throw new Error(`${flag} is required`);
  return value;
}

function usage() {
  console.log(`Phase 8 — Agent Capacity

Commands:
  evaluate --agent <id> --user-limit <cents> --policy-limit <cents>
           [--exposure <cents>] [--request <cents>] [--ttl <seconds>]
           [--reputation-store <path>] [--capacity-store <path>]
  show     --agent <id> [--capacity-store <path>]
  x401     --agent <id> [--capacity-store <path>]
`);
}

const command = process.argv[2];
if (!command || command === "help" || process.argv.includes("--help")) {
  usage();
  process.exit(0);
}

const agentId = requiredNumber("--agent");
const capacityStore = new FileCapacityStore(argValue("--capacity-store"));

switch (command) {
  case "evaluate": {
    const reputationStore = new FileReputationStore(argValue("--reputation-store"));
    const evaluation = evaluateCapacity({
      version: "1.0",
      agentId,
      reputation: reputationStore.metrics(agentId),
      currentExposureCents: Number(argValue("--exposure") ?? 0),
      userLimitCents: requiredNumber("--user-limit"),
      policyLimitCents: requiredNumber("--policy-limit"),
      requestedAmountCents: argValue("--request")
        ? Number(argValue("--request"))
        : undefined,
      evaluatedAt: new Date().toISOString(),
      ttlSeconds: Number(argValue("--ttl") ?? 900),
    });
    console.log(JSON.stringify(capacityStore.put(evaluation), null, 2));
    break;
  }
  case "show": {
    const evaluation = capacityStore.get(agentId);
    if (!evaluation) throw new Error(`No capacity evaluation for agent ${agentId}`);
    console.log(JSON.stringify(evaluation, null, 2));
    break;
  }
  case "x401": {
    const evaluation = capacityStore.get(agentId);
    if (!evaluation) throw new Error(`No capacity evaluation for agent ${agentId}`);
    console.log(JSON.stringify(toX401Authorization(evaluation), null, 2));
    break;
  }
  default:
    usage();
    throw new Error(`Unknown command: ${command}`);
}