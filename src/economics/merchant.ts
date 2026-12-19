import { createHash } from "node:crypto";
import { loadPublicWalletBundle } from "../wallets/store.js";
import {
  merchantBindingSchema,
  type IncentiveClaimInput,
  type MerchantBinding,
  type MerchantRole,
} from "./contracts.js";

const MERCHANT_ROLES: MerchantRole[] = [
  "merchant1",
  "merchant2",
  "merchant3",
  "merchant4",
];

export function merchantKey(input: Pick<IncentiveClaimInput, "merchantName" | "merchantDomain">) {
  return (input.merchantDomain ?? input.merchantName).trim().toLowerCase();
}

export function resolveMerchantBinding(
  input: Pick<IncentiveClaimInput, "merchantName" | "merchantDomain">,
): MerchantBinding {
  const key = merchantKey(input);
  const digest = createHash("sha256").update(key).digest();
  const role = MERCHANT_ROLES[digest[0]! % MERCHANT_ROLES.length]!;
  const wallet = loadPublicWalletBundle().wallets.find((candidate) => candidate.role === role);
  if (!wallet) throw new Error(`Public wallet missing for ${role}`);
  return merchantBindingSchema.parse({ role, address: wallet.address, merchantKey: key });
}