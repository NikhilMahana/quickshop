import { z } from "zod";

export const receiptHashSchema = z
  .string()
  .regex(/^0x[0-9a-fA-F]{64}$/, "Expected a 32-byte hash");

export const receiptAddressSchema = z
  .string()
  .regex(/^0x[0-9a-fA-F]{40}$/, "Expected a 20-byte EVM address");

export const receiptOutcomeSchema = z.enum([
  "AUTHORIZED",
  "SETTLED",
  "DECLINED",
  "REVERSED",
  "REFUNDED",
  "RECONCILIATION_REQUIRED",
]);

export const receiptInputSchema = z
  .object({
    version: z.literal("1.0"),
    commerceEventId: z.string().trim().min(1),
    agent: z
      .object({
        agentId: z.number().int().positive(),
        walletAddress: receiptAddressSchema,
      })
      .strict(),
    intentHash: receiptHashSchema,
    offerHash: receiptHashSchema,
    policyBundleHash: receiptHashSchema,
    context: z
      .object({
        category: z.string().trim().min(1),
        policyViolationCount: z.number().int().nonnegative().safe().default(0),
      })
      .strict(),
    settlement: z
      .object({
        rail: z.literal("x402"),
        x402Version: z.literal(2),
        network: z.literal("eip155:10143"),
        paymentId: z.string().trim().min(1),
        paymentRefHash: receiptHashSchema,
        authorizationNonce: receiptHashSchema.optional(),
        outcome: receiptOutcomeSchema,
        completionReason: z.string().trim().min(1).optional(),
        facilitatorRef: z.string().trim().min(1).optional(),
      })
      .strict(),
    purchaseAmountCents: z.number().int().nonnegative().safe(),
    payment: z
      .object({
        selectedMerchantAddress: receiptAddressSchema,
        monadIncentiveTxHash: receiptHashSchema,
        grossIncentiveMicros: z.number().int().positive().safe(),
        cashbackMicros: z.number().int().nonnegative().safe(),
        agentShareMicros: z.number().int().nonnegative().safe(),
        cashbackVaultAddress: receiptAddressSchema.optional(),
        commerceAuthorizationTxHash: receiptHashSchema.optional(),
        vaultSettlementTxHash: receiptHashSchema.optional(),
        cashbackClaimTxHash: receiptHashSchema.optional(),
      })
      .strict()
      .optional(),
    realizedCashbackMicros: z.number().int().nonnegative().safe().default(0),
    timestamp: z.string().datetime({ offset: true }),
  })
  .strict()
  .superRefine((input, context) => {
    if (input.payment) {
      if (
        input.payment.cashbackMicros + input.payment.agentShareMicros !==
        input.payment.grossIncentiveMicros
      ) {
        context.addIssue({
          code: "custom",
          path: ["payment"],
          message: "Cashback and agent share must equal gross incentive",
        });
      }
      if (input.realizedCashbackMicros > input.payment.cashbackMicros) {
        context.addIssue({
          code: "custom",
          path: ["realizedCashbackMicros"],
          message: "Realized cashback cannot exceed allocated cashback",
        });
      }
    } else if (input.realizedCashbackMicros !== 0) {
      context.addIssue({
        code: "custom",
        path: ["realizedCashbackMicros"],
        message: "Cashback cannot be realized without payment evidence",
      });
    }

    if (input.realizedCashbackMicros % 10_000 !== 0) {
      context.addIssue({
        code: "custom",
        path: ["realizedCashbackMicros"],
        message: "Realized cashback must resolve to exact USD cents",
      });
    }
    if (input.settlement.outcome === "SETTLED" && !input.settlement.completionReason) {
      context.addIssue({
        code: "custom",
        path: ["settlement", "completionReason"],
        message: "Settled x402 evidence requires a completion reason",
      });
    }
    if (
      input.payment?.cashbackClaimTxHash &&
      input.realizedCashbackMicros !== input.payment.cashbackMicros
    ) {
      context.addIssue({
        code: "custom",
        path: ["realizedCashbackMicros"],
        message: "Confirmed cashback claim must realize the full cashback allocation",
      });
    }
  });

export const commerceReceiptSchema = receiptInputSchema.extend({
  revision: z.number().int().positive(),
  previousReceiptHash: receiptHashSchema.optional(),
  effectiveSpendCents: z.number().int().nonnegative().safe(),
  cashbackCents: z.number().int().nonnegative().safe(),
  netHumanCostCents: z.number().int().nonnegative().safe(),
  receiptHash: receiptHashSchema,
});

export type ReceiptInput = z.infer<typeof receiptInputSchema>;
export type CommerceReceipt = z.infer<typeof commerceReceiptSchema>;
export type ReceiptOutcome = z.infer<typeof receiptOutcomeSchema>;
