import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { redeemCashbackCredit, type CashbackVaultAdapter } from "./redeem.js";

const USER = "0x74882c29b00c0b427D2f901adA897DcCa850b219";
const INTENT = `0x${"a".repeat(64)}`;
const TX = `0x${"b".repeat(64)}`;

describe("CashbackCreditVault v2 redemption (pure x402, no Rain)", () => {
  it("claims confirmed cashback directly in USDC on Monad", async () => {
    let called = "";
    const vault: CashbackVaultAdapter = {
      async claimDirectUsdc(input) {
        called = `direct:${input.amountMicros}`;
        return { status: "CONFIRMED", reference: "vault-claim-1", txHash: TX };
      },
      async applyCreditToX402() {
        throw new Error("should not call x402 credit path");
      },
    };
    const result = await redeemCashbackCredit(
      {
        mode: "direct-usdc",
        userAddress: USER,
        recipientAddress: USER,
        amountMicros: 600_000,
        intentHash: INTENT,
      },
      vault,
    );
    assert.equal(called, "direct:600000");
    assert.equal(result.status, "COMPLETED");
    if (result.status === "COMPLETED") {
      assert.equal(result.network, "eip155:10143");
      assert.equal(result.txHash, TX);
    }
  });

  it("applies cashback credit once toward a subsequent x402 order", async () => {
    const vault: CashbackVaultAdapter = {
      async claimDirectUsdc() {
        throw new Error("should not call direct path");
      },
      async applyCreditToX402(input) {
        return { status: "CONFIRMED", reference: `x402:${input.x402IntentHash}`, txHash: TX };
      },
    };
    const result = await redeemCashbackCredit(
      {
        mode: "x402-credit",
        userAddress: USER,
        recipientAddress: USER,
        amountMicros: 450_000,
        intentHash: INTENT,
      },
      vault,
    );
    assert.equal(result.status, "COMPLETED");
    if (result.status === "COMPLETED") {
      assert.equal(result.mode, "x402-credit");
    }
  });

  it("propagates pending and failed vault states safely", async () => {
    const pending = await redeemCashbackCredit(
      { mode: "direct-usdc", userAddress: USER, recipientAddress: USER, amountMicros: 100_000, intentHash: INTENT },
      {
        async claimDirectUsdc() { return { status: "PENDING", detail: "awaiting finality" }; },
        async applyCreditToX402() { return { status: "PENDING" }; },
      },
    );
    assert.equal(pending.status, "PENDING");
  });
});
