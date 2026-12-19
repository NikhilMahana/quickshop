import { createHmac, timingSafeEqual } from "node:crypto";
import { canonicalReceiptJson, hashReceipt } from "../receipts/hash.js";
import type { GuardrailDecision, UnsignedGuardrailDecision } from "../phases/phase2/schemas.js";

function signature(secret: string, decision: UnsignedGuardrailDecision): string {
  return `0x${createHmac("sha256", secret).update(canonicalReceiptJson(decision)).digest("hex")}`;
}

export class DecisionAuthenticator {
  private readonly consumed = new Set<string>();

  constructor(private readonly providerSecrets: Record<string, string>) {}

  signer(providerId: string) {
    const secret = this.providerSecrets[providerId];
    if (!secret) throw new Error(`Missing decision secret for ${providerId}`);
    return (decision: UnsignedGuardrailDecision) => signature(secret, decision);
  }

  verifyAndConsume(decision: GuardrailDecision): boolean {
    const secret = this.providerSecrets[decision.providerId];
    if (!secret) return false;
    const { signature: supplied, ...unsigned } = decision;
    const expected = signature(secret, unsigned);
    const suppliedBytes = Buffer.from(supplied);
    const expectedBytes = Buffer.from(expected);
    if (
      suppliedBytes.length !== expectedBytes.length ||
      !timingSafeEqual(suppliedBytes, expectedBytes)
    ) {
      return false;
    }
    const replayKey = hashReceipt(decision);
    if (this.consumed.has(replayKey)) return false;
    this.consumed.add(replayKey);
    return true;
  }
}