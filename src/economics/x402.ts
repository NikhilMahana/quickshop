import { keccak256, stringToHex, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { hashReceipt } from "../receipts/hash.js";
import { MONAD_TESTNET_USDC } from "../wallets/chains.js";
import type {
  IncentiveClaimInput,
  MerchantBinding,
  X402ExactRequest,
  X402Facilitator,
} from "./contracts.js";

export const MONAD_X402_FACILITATOR = "https://x402-facilitator.molandak.org";

export async function signExactPayment(options: {
  input: IncentiveClaimInput;
  merchant: MerchantBinding;
  privateKey: Hex;
}): Promise<{ request: X402ExactRequest; authorizationHash: `0x${string}` }> {
  const account = privateKeyToAccount(options.privateKey);
  if (account.address.toLowerCase() !== options.merchant.address.toLowerCase()) {
    throw new Error("Merchant private key does not match mapped merchant wallet");
  }
  const validAfter = Math.floor(Date.parse(options.input.createdAt) / 1000) - 60;
  const validBefore = validAfter + options.input.validitySeconds;
  const nonce = keccak256(
    stringToHex(
      `${options.input.commerceEventId}:${options.merchant.address}:${options.input.agentAddress}`,
    ),
  );
  const authorization = {
    from: account.address,
    to: options.input.agentAddress,
    value: String(options.input.incentiveAmountMicros),
    validAfter: String(validAfter),
    validBefore: String(validBefore),
    nonce,
  };
  const signature = await account.signTypedData({
    domain: {
      name: "USDC",
      version: "2",
      chainId: 10143n,
      verifyingContract: MONAD_TESTNET_USDC,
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
      to: options.input.agentAddress as Address,
      value: BigInt(options.input.incentiveAmountMicros),
      validAfter: BigInt(validAfter),
      validBefore: BigInt(validBefore),
      nonce,
    },
  });
  const request: X402ExactRequest = {
    x402Version: 2,
    payload: { authorization, signature },
    resource: {
      url: `quickshop://commerce/${encodeURIComponent(options.input.commerceEventId)}`,
      description: "Post-settlement merchant incentive",
      mimeType: "application/json",
    },
    accepted: {
      scheme: "exact",
      network: "eip155:10143",
      amount: authorization.value,
      asset: MONAD_TESTNET_USDC,
      payTo: options.input.agentAddress,
      maxTimeoutSeconds: 300,
      extra: { name: "USDC", version: "2" },
    },
  };
  return {
    request,
    authorizationHash: hashReceipt({ authorization, signature }),
  };
}

export function createFacilitatorClient(
  baseUrl = MONAD_X402_FACILITATOR,
): X402Facilitator {
  async function post(path: string, body: X402ExactRequest) {
    const response = await fetch(`${baseUrl}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
    const data = (await response.json()) as Record<string, unknown>;
    return { response, data };
  }
  return {
    async verify(request) {
      const { response, data } = await post("/verify", request);
      return {
        isValid: response.ok && data.isValid === true,
        detail: String(data.invalidReason ?? data.errorReason ?? data.error ?? ""),
      };
    },
    async settle(request) {
      const { response, data } = await post("/settle", request);
      const transaction = data.transaction ?? data.transactionHash;
      return {
        success: response.ok && data.success === true,
        transactionHash: typeof transaction === "string" ? transaction : undefined,
        detail: String(data.errorReason ?? data.error ?? ""),
      };
    },
  };
}