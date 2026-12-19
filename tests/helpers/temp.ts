import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach } from "vitest";

const temps: string[] = [];

export function tempProfilesPath(prefix = "mx402-phase3-") {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  temps.push(dir);
  return join(dir, "profiles.json");
}

afterEach(() => {
  while (temps.length) {
    const dir = temps.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});
