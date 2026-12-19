import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { describe, it } from "node:test";
import { assertNoSensitiveFields } from "./index.js";

describe("Phase 12 security hardening", () => {
  it("rejects sensitive fields at any response depth", () => {
    assert.doesNotThrow(() =>
      assertNoSensitiveFields({ transaction: { id: "tx", last4: "4242" } }),
    );
    assert.throws(() =>
      assertNoSensitiveFields({ stage: { nested: [{ privateKey: "never" }] } }),
    );
    assert.throws(() => assertNoSensitiveFields({ card: { cvc: "123" } }));
  });

  it("keeps all local secret files out of Git", () => {
    const tracked = execFileSync(
      "git",
      ["ls-files", ".env", ".wallets.monad.json", ".cashback.deployer.json"],
      { encoding: "utf8" },
    ).trim();
    assert.equal(tracked, "");
    for (const file of [".env", ".wallets.monad.json", ".cashback.deployer.json"]) {
      assert.doesNotThrow(() =>
        execFileSync("git", ["check-ignore", "--quiet", file]),
      );
    }
  });
});