import { z } from "zod";

const addressSchema = z.string().regex(/^0x[0-9a-fA-F]{40}$/);
const hashSchema = z.string().regex(/^0x[0-9a-fA-F]{64}$/);

export const cashbackRedemptionSchema = z
  .object({
    mode: z.enum(["direct-usdc", "x402-credit"]),
    userAddress: addressSchema,
    recipientAddress: addressSchema,
    amountMicros: z.number().int().positive().safe(),
    intentHash: hashSchema,
  })
  .strict();

export type CashbackRedemptionInput = z.infer<typeof cashbackRedemptionSchema>;

export type VaultAdapterResult =
  | { status: "CONFIRMED"; reference: string; txHash: string }
  | { status: "PENDING"; reference?: string; detail?: string }
  | { status: "FAILED"; reference?: string; detail: string };

export type CashbackVaultAdapter = {
  claimDirectUsdc(input: {
    userAddress: string;
    recipientAddress: string;
    amountMicros: number;
    payoutIntentHash: string;
  }): Promise<VaultAdapterResult>;
  applyCreditToX402(input: {
    userAddress: string;
    amountMicros: number;
    x402IntentHash: string;
  }): Promise<VaultAdapterResult>;
};

export type CashbackRedemptionResult =
  | { status: "PENDING"; mode: CashbackRedemptionInput["mode"]; detail: string; vaultReference?: string }
  | { status: "FAILED"; mode: CashbackRedemptionInput["mode"]; detail: string; vaultReference?: string }
  | {
      status: "COMPLETED";
      mode: CashbackRedemptionInput["mode"];
      vaultReference: string;
      txHash: string;
      recipientAddress: string;
      amountMicros: number;
      network: "eip155:10143";
    };

/**
 * Redeems confirmed cashback from CashbackCreditVault either directly as Monad USDC
 * or as a single-use credit applied to a subsequent x402 checkout.
 */
export async function redeemCashbackCredit(
  inputRaw: unknown,
  vault: CashbackVaultAdapter,
): Promise<CashbackRedemptionResult> {
  const input = cashbackRedemptionSchema.parse(inputRaw);
  const res =
    input.mode === "direct-usdc"
      ? await vault.claimDirectUsdc({
          userAddress: input.userAddress,
          recipientAddress: input.recipientAddress,
          amountMicros: input.amountMicros,
          payoutIntentHash: input.intentHash,
        })
      : await vault.applyCreditToX402({
          userAddress: input.userAddress,
          amountMicros: input.amountMicros,
          x402IntentHash: input.intentHash,
        });

  if (res.status === "PENDING") {
    return {
      status: "PENDING",
      mode: input.mode,
      detail: res.detail ?? "Cashback vault transaction pending confirmation",
      vaultReference: res.reference,
    };
  }
  if (res.status === "FAILED") {
    return {
      status: "FAILED",
      mode: input.mode,
      detail: res.detail,
      vaultReference: res.reference,
    };
  }
  return {
    status: "COMPLETED",
    mode: input.mode,
    vaultReference: res.reference,
    txHash: res.txHash,
    recipientAddress: input.recipientAddress,
    amountMicros: input.amountMicros,
    network: "eip155:10143",
  };
}
