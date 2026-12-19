#!/usr/bin/env node
/**
 * Phase 3 aggressive verifier (wraps vitest).
 *   npm run phase3:verify
 */
import { spawnSync } from "node:child_process";

const result = spawnSync("npx", ["vitest", "run", "tests/phase3"], {
  stdio: "inherit",
  cwd: process.cwd(),
  env: process.env,
});

if (result.status === 0) {
  console.log("\nPhase 3 overall: PASS");
} else {
  console.error("\nPhase 3 overall: FAIL");
}
process.exit(result.status ?? 1);
