import { createHash } from "node:crypto";
import { keccak256, stringToHex, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { MONAD_TESTNET_USDC } from "../wallets/chains.js";

export const X402_VERSION = 2 as const;
export const X402_NETWORK = "eip155:10143" as const;
export const X402_FACILITATOR_DEFAULT = "https://x402-facilitator.molandak.org";
export const X402_USDC_DECIMALS = 6;
export const X402_MICROS_PER_CENT = 10_000;

export type X402PaymentRequirement = {
  scheme: "exact";
  network: typeof X402_NETWORK;
  amount: string;
  asset: Address;
  payTo: Address;
  maxTimeoutSeconds: number;
  extra: {
    name: "USDC";
    version: "2";
    orderId: string;
    mcc: string;
    hardCeilingCents: number;
    cashbackMicros: number;
    agentShareMicros: number;
  };
};

export type PaymentRequired402 = {
  x402Version: typeof X402_VERSION;
  error: "PAYMENT_REQUIRED";
  resource: {
    url: string;
    description: string;
    mimeType: "application/json";
  };
  accepts: [X402PaymentRequirement];
};

export type X402AuthorizationPayload = {
  from: Address;
  to: Address;
  value: string;
  validAfter: string;
  validBefore: string;
  nonce: Hex;
};

export type X402PaymentHeader = {
  x402Version: typeof X402_VERSION;
  resource: PaymentRequired402["resource"];
  accepted: X402PaymentRequirement;
  payload: {
    authorization: X402AuthorizationPayload;
    signature: Hex;
  };
};

export type X402GuardrailEnvelope = {
  amountCents: number;
  hardCeilingCents: number;
  authorizedCapacityCents: number;
  merchantCategoryCode: string;
  allowedMccs: string[];
  expiresAt: string;
  now: string;
  nonce: string;
  usedNonces?: Set<string>;
};

export type GuardrailCheckResult =
  | { ok: true; amountMicros: number; exactCeilingEnforced: true }
  | { ok: false; code: string; detail: string };

export function centsToUsdcMicros(cents: number): number {
  if (!Number.isInteger(cents) || cents < 0) {
    throw new Error("cents must be a non-negative integer");
  }
  return cents * X402_MICROS_PER_CENT;
}

export function deterministicX402Nonce(seed: string): Hex {
  return keccak256(stringToHex(seed));
}

export function hashX402Object(value: unknown): Hex {
  return `0x${createHash("sha256").update(JSON.stringify(value)).digest("hex")}`;
}

/**
 * Deterministic pre-flight guardrail check before signing any x402 authorization.
 * Unlike virtual cards (which require a 1.2x auth ceiling workaround), x402 enforces
 * the EXACT integer USDC micro-unit amount in the EIP-3009 TransferWithAuthorization.
 */
export function assertX402Guardrails(
  envelope: X402GuardrailEnvelope,
): GuardrailCheckResult {
  if (!Number.isInteger(envelope.amountCents) || envelope.amountCents <= 0) {
    return { ok: false, code: "INVALID_AMOUNT", detail: "Checkout amount must be a positive integer in cents" };
  }
  if (envelope.amountCents > envelope.hardCeilingCents) {
    return {
      ok: false,
      code: "EXCEEDS_HARD_BUDGET",
      detail: `Amount ${envelope.amountCents}c exceeds exact hard budget ${envelope.hardCeilingCents}c`,
    };
  }
  if (envelope.amountCents > envelope.authorizedCapacityCents) {
    return {
      ok: false,
      code: "EXCEEDS_DELEGATED_CAPACITY",
      detail: `Amount ${envelope.amountCents}c exceeds ERC-8004 capacity ${envelope.authorizedCapacityCents}c`,
    };
  }
  if (!envelope.allowedMccs.includes(envelope.merchantCategoryCode)) {
    return {
      ok: false,
      code: "MCC_NOT_ALLOWED",
      detail: `MCC ${envelope.merchantCategoryCode} is outside compiled allowlist [${envelope.allowedMccs.join(", ")}]`,
    };
  }
  if (Date.parse(envelope.now) >= Date.parse(envelope.expiresAt)) {
    return {
      ok: false,
      code: "POLICY_EXPIRED",
      detail: `Compiled guardrail policy expired at ${envelope.expiresAt}`,
    };
  }
  if (envelope.usedNonces?.has(envelope.nonce)) {
    return {
      ok: false,
      code: "NONCE_REPLAY_DETECTED",
      detail: `x402 authorization nonce ${envelope.nonce} has already been consumed`,
    };
  }
  return {
    ok: true,
    amountMicros: centsToUsdcMicros(envelope.amountCents),
    exactCeilingEnforced: true,
  };
}

/**
 * Constructs a standard HTTP 402 Payment Required challenge payload (x402 v2).
 */
export function buildPaymentRequiredChallenge(input: {
  orderId: string;
  title: string;
  priceCents: number;
  hardCeilingCents: number;
  merchantAddress: Address;
  merchantCategoryCode: string;
  cashbackMicros: number;
  agentShareMicros: number;
  maxTimeoutSeconds?: number;
}): { challenge: PaymentRequired402; headerValue: string } {
  const amountMicros = centsToUsdcMicros(input.priceCents);
  const resource = {
    url: `quickshop://ucp/checkout/${encodeURIComponent(input.orderId)}`,
    description: `Shopify UCP order via x402: ${input.title}`,
    mimeType: "application/json" as const,
  };
  const challenge: PaymentRequired402 = {
    x402Version: X402_VERSION,
    error: "PAYMENT_REQUIRED",
    resource,
    accepts: [
      {
        scheme: "exact",
        network: X402_NETWORK,
        amount: String(amountMicros),
        asset: MONAD_TESTNET_USDC,
        payTo: input.merchantAddress,
        maxTimeoutSeconds: input.maxTimeoutSeconds ?? 300,
        extra: {
          name: "USDC",
          version: "2",
          orderId: input.orderId,
          mcc: input.merchantCategoryCode,
          hardCeilingCents: input.hardCeilingCents,
          cashbackMicros: input.cashbackMicros,
          agentShareMicros: input.agentShareMicros,
        },
      },
    ],
  };
  const headerValue = Buffer.from(JSON.stringify(challenge), "utf8").toString("base64");
  return { challenge, headerValue };
}

/**
 * Signs an exact-amount EIP-3009 TransferWithAuthorization payload for USDC on Monad Testnet.
 */
export async function signX402CheckoutPayment(input: {
  challenge: PaymentRequired402;
  buyerPrivateKey: Hex;
  now: Date;
  validitySeconds?: number;
}): Promise<{ paymentHeader: X402PaymentHeader; paymentHeaderBase64: string; authorizationHash: Hex }> {
  const requirement = input.challenge.accepts[0];
  const account = privateKeyToAccount(input.buyerPrivateKey);
  const validAfter = Math.floor(input.now.getTime() / 1000) - 60;
  const validBefore = validAfter + (input.validitySeconds ?? requirement.maxTimeoutSeconds);
  const nonce = deterministicX402Nonce(
    `quickshop:${requirement.extra.orderId}:${account.address}:${requirement.payTo}:${requirement.amount}`,
  );
  const authorization: X402AuthorizationPayload = {
    from: account.address,
    to: requirement.payTo,
    value: requirement.amount,
    validAfter: String(validAfter),
    validBefore: String(validBefore),
    nonce,
  };
  const signature = await account.signTypedData({
    domain: {
      name: "USDC",
      version: "2",
      chainId: 10143n,
      verifyingContract: requirement.asset,
    },
    types: {
      TransferWithAuthorization: [
        { name: "from", type: "address" },
        { name: "to", type: "address" },
        { name: "value", type: "uint256" },
        { name: "validAfter", type: "uint256" },
        { name: "validBefore", type: "uint256" },
        { name: "nonce", type: "bytes32" },
      ],
    },
    primaryType: "TransferWithAuthorization",
    message: {
      from: account.address,
      to: requirement.payTo,
      value: BigInt(requirement.amount),
      validAfter: BigInt(validAfter),
      validBefore: BigInt(validBefore),
      nonce,
    },
  });
  const paymentHeader: X402PaymentHeader = {
    x402Version: X402_VERSION,
    resource: input.challenge.resource,
    accepted: requirement,
    payload: { authorization, signature },
  };
  const paymentHeaderBase64 = Buffer.from(JSON.stringify(paymentHeader), "utf8").toString("base64");
  return {
    paymentHeader,
    paymentHeaderBase64,
    authorizationHash: hashX402Object({ authorization, signature }),
  };
}

export type X402CheckoutFacilitator = {
  verify(payment: X402PaymentHeader): Promise<{ isValid: boolean; detail?: string }>;
  settle(
    payment: X402PaymentHeader,
  ): Promise<{ success: boolean; transactionHash?: Hex; settledAt?: string; detail?: string }>;
};

/**
 * Deterministic in-process facilitator for safe demos & automated tests.
 * Validates exact amount, time window, EIP-3009 signature format, and nonce uniqueness.
 */
export function createLocalX402Facilitator(now: () => Date = () => new Date()): X402CheckoutFacilitator {
  const consumed = new Set<string>();
  const settledHashes = new Map<string, Hex>();

  return {
    async verify(payment) {
      const { authorization, signature } = payment.payload;
      if (payment.x402Version !== 2) {
        return { isValid: false, detail: "Unsupported x402 version" };
      }
      if (authorization.value !== payment.accepted.amount) {
        return { isValid: false, detail: "Signed amount does not match exact HTTP 402 quote" };
      }
      if (authorization.to.toLowerCase() !== payment.accepted.payTo.toLowerCase()) {
        return { isValid: false, detail: "Recipient mismatch" };
      }
      if (!/^0x[0-9a-fA-F]{130}$/.test(signature)) {
        return { isValid: false, detail: "Invalid EIP-3009 signature format" };
      }
      const nowSec = Math.floor(now().getTime() / 1000);
      if (nowSec < Number(authorization.validAfter) || nowSec > Number(authorization.validBefore)) {
        return { isValid: false, detail: "Authorization outside valid time window" };
      }
      if (consumed.has(authorization.nonce)) {
        return { isValid: false, detail: "Nonce already settled (replay rejected)" };
      }
      return { isValid: true };
    },
    async settle(payment) {
      const nonce = payment.payload.authorization.nonce;
      const existing = settledHashes.get(nonce);
      if (existing) {
        return { success: true, transactionHash: existing, settledAt: now().toISOString() };
      }
      const verification = await this.verify(payment);
      if (!verification.isValid) {
        return { success: false, detail: verification.detail };
      }
      consumed.add(nonce);
      const txHash = hashX402Object({
        rail: "x402-v2-local",
        network: payment.accepted.network,
        nonce,
        amount: payment.payload.authorization.value,
        to: payment.payload.authorization.to,
      });
      settledHashes.set(nonce, txHash);
      return { success: true, transactionHash: txHash, settledAt: now().toISOString() };
    },
  };
}
