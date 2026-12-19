import type { Address, Hex } from "viem";
import {
  assertX402Guardrails,
  buildPaymentRequiredChallenge,
  centsToUsdcMicros,
  createLocalX402Facilitator,
  signX402CheckoutPayment,
  X402_NETWORK,
  X402_VERSION,
  type PaymentRequired402,
  type X402CheckoutFacilitator,
} from "../../x402/index.js";
import type { AuctionProduct } from "./auction.js";

export type X402CheckoutResult = {
  ok: true;
  provider: "x402";
  x402Version: typeof X402_VERSION;
  network: typeof X402_NETWORK;
  productId: string;
  title: string;
  priceUsdc: number;
  priceMicros: number;
  bidUsdc: number;
  userCashbackCents: number;
  agentShareCents: number;
  netHumanCostCents: number;
  /** Exact hard ceiling enforced directly by EIP-3009 amount (no 1.2x padding). */
  hardCeilingCents: number;
  exactCeilingEnforced: true;
  paymentId: string;
  authorizationNonce: Hex;
  authorizationHash: Hex;
  settlementTxHash: Hex;
  challenge: PaymentRequired402;
  merchantCategoryCode: string;
  expiresAt: string;
  merchantCheckoutUrl?: string;
  note: string;
};

const DEFAULT_DEMO_MERCHANT: Address = "0x9997E385078F995E03db9F615035DfBf9192315f";
// Deterministic Hardhat/Anvil test key used strictly for local non-fund demo signing.
const DEFAULT_DEMO_BUYER_KEY: Hex =
  "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";

/**
 * Executes a direct HTTP 402 / x402 v2 checkout with exact guardrail enforcement.
 * Replaces the legacy virtual card checkout flow completely.
 */
export async function executeX402Checkout(
  product: AuctionProduct,
  options: {
    merchantAddress?: Address;
    buyerPrivateKey?: Hex;
    authorizedCapacityCents?: number;
    allowedMccs?: string[];
    facilitator?: X402CheckoutFacilitator;
    now?: () => Date;
  } = {},
): Promise<X402CheckoutResult> {
  const now = options.now?.() ?? new Date();
  const priceCents = Math.max(1, Number(product.priceMinCents) || 1);
  const hardCeilingCents = product.hardBudgetCents ?? priceCents;
  const authorizedCapacityCents = options.authorizedCapacityCents ?? Math.max(hardCeilingCents, 50_000);
  const allowedMccs = options.allowedMccs ?? [product.merchantCategoryCode];
  const expiresAt = new Date(now.getTime() + 5 * 60 * 1000).toISOString();
  const merchantAddress = options.merchantAddress ?? DEFAULT_DEMO_MERCHANT;
  const buyerPrivateKey = options.buyerPrivateKey ?? DEFAULT_DEMO_BUYER_KEY;

  const orderId = `qs_${product.productId}_${priceCents}`;
  const { challenge } = buildPaymentRequiredChallenge({
    orderId,
    title: product.title,
    priceCents,
    hardCeilingCents,
    merchantAddress,
    merchantCategoryCode: product.merchantCategoryCode,
    cashbackMicros: centsToUsdcMicros(product.userCashbackCents),
    agentShareMicros: centsToUsdcMicros(product.agentShareCents),
  });

  const signed = await signX402CheckoutPayment({
    challenge,
    buyerPrivateKey,
    now,
  });

  const guardrails = assertX402Guardrails({
    amountCents: priceCents,
    hardCeilingCents,
    authorizedCapacityCents,
    merchantCategoryCode: product.merchantCategoryCode,
    allowedMccs,
    expiresAt,
    now: now.toISOString(),
    nonce: signed.paymentHeader.payload.authorization.nonce,
  });
  if (!guardrails.ok) {
    throw new Error(`x402 guardrail denied (${guardrails.code}): ${guardrails.detail}`);
  }

  const facilitator = options.facilitator ?? createLocalX402Facilitator(() => now);
  const verified = await facilitator.verify(signed.paymentHeader);
  if (!verified.isValid) {
    throw new Error(`x402 verification failed: ${verified.detail ?? "invalid payment"}`);
  }
  const settled = await facilitator.settle(signed.paymentHeader);
  if (!settled.success || !settled.transactionHash) {
    throw new Error(`x402 settlement failed: ${settled.detail ?? "settlement rejected"}`);
  }

  const seller = product.sellers?.[0];
  return {
    ok: true,
    provider: "x402",
    x402Version: X402_VERSION,
    network: X402_NETWORK,
    productId: product.productId,
    title: product.title,
    priceUsdc: Number((priceCents / 100).toFixed(6)),
    priceMicros: guardrails.amountMicros,
    bidUsdc: product.bidUsdc,
    userCashbackCents: product.userCashbackCents,
    agentShareCents: product.agentShareCents,
    netHumanCostCents: product.netHumanCostCents,
    hardCeilingCents,
    exactCeilingEnforced: true,
    paymentId: orderId,
    authorizationNonce: signed.paymentHeader.payload.authorization.nonce,
    authorizationHash: signed.authorizationHash,
    settlementTxHash: settled.transactionHash,
    challenge,
    merchantCategoryCode: product.merchantCategoryCode,
    expiresAt,
    merchantCheckoutUrl: seller?.checkoutUrl,
    note: "x402 v2 exact-amount EIP-3009 USDC authorization verified and settled on Monad.",
  };
}
