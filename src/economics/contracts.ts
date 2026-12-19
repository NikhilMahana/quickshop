import { z } from "zod";
import { receiptAddressSchema, receiptHashSchema } from "../receipts/contracts.js";

export const merchantRoleSchema = z.enum([
  "merchant1",
  "merchant2",
  "merchant3",
  "merchant4",
]);

export const incentiveClaimInputSchema = z
  .object({
    version: z.literal("1.0"),
    commerceEventId: z.string().trim().min(1),
    agentId: z.number().int().positive(),
    agentAddress: receiptAddressSchema,
    intentHash: receiptHashSchema,
    offerHash: receiptHashSchema,
    policyBundleHash: receiptHashSchema,
    productId: z.string().trim().min(1),
    merchantName: z.string().trim().min(1),
    merchantDomain: z.string().trim().min(1).optional(),
    priceCents: z.number().int().positive().safe(),
    incentiveAmountMicros: z.number().int().positive().safe(),
    cashbackBasisPoints: z.number().int().min(0).max(10_000).default(6_000),
    checkoutPaymentId: z.string().trim().min(1),
    checkoutPaymentRefHash: receiptHashSchema,
    createdAt: z.string().datetime({ offset: true }),
    validitySeconds: z.number().int().positive().max(3_600).default(900),
  })
  .strict();

export const merchantBindingSchema = z
  .object({
    role: merchantRoleSchema,
    address: receiptAddressSchema,
    merchantKey: z.string().trim().min(1),
  })
  .strict();

export const incentiveClaimStatusSchema = z.enum([
  "CREATED",
  "SETTLEMENT_VERIFIED",
  "PAYMENT_SIGNED",
  "PAYMENT_VERIFIED",
  "PAYMENT_SETTLED",
  "FAILED",
]);

export const incentiveClaimRecordSchema = z
  .object({
    input: incentiveClaimInputSchema,
    merchant: merchantBindingSchema,
    status: incentiveClaimStatusSchema,
    checkoutSettlementReference: z.string().optional(),
    paymentAuthorizationHash: receiptHashSchema.optional(),
    paymentTransactionHash: receiptHashSchema.optional(),
    failureCode: z.string().optional(),
    detail: z.string().optional(),
    updatedAt: z.string().datetime({ offset: true }),
  })
  .strict();

export type MerchantRole = z.infer<typeof merchantRoleSchema>;
export type IncentiveClaimInput = z.infer<typeof incentiveClaimInputSchema>;
export type MerchantBinding = z.infer<typeof merchantBindingSchema>;
export type IncentiveClaimRecord = z.infer<typeof incentiveClaimRecordSchema>;

export type X402ExactRequest = {
  x402Version: 2;
  payload: {
    authorization: {
      from: string;
      to: string;
      value: string;
      validAfter: string;
      validBefore: string;
      nonce: string;
    };
    signature: string;
  };
  resource: {
    url: string;
    description: string;
    mimeType: "application/json";
  };
  accepted: {
    scheme: "exact";
    network: "eip155:10143";
    amount: string;
    asset: string;
    payTo: string;
    maxTimeoutSeconds: number;
    extra: { name: "USDC"; version: "2" };
  };
};

export type CheckoutSettlementEvidence = {
  status: "CONFIRMED" | "PENDING" | "FAILED";
  reference?: string;
  detail?: string;
};

export type X402Facilitator = {
  verify(request: X402ExactRequest): Promise<{ isValid: boolean; detail?: string }>;
  settle(
    request: X402ExactRequest,
  ): Promise<{ success: boolean; transactionHash?: string; detail?: string }>;
};

export type IncentiveClaimStore = {
  get(commerceEventId: string): Promise<IncentiveClaimRecord | undefined>;
  put(record: IncentiveClaimRecord): Promise<void>;
};