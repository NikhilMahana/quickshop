import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { z } from "zod";
import { buildCommerceReceipt } from "./builder.js";
import { commerceReceiptSchema, type CommerceReceipt } from "./contracts.js";
import {
  transitionCommerceReceipt,
  type ReceiptTransition,
} from "./lifecycle.js";

const receiptEntrySchema = z
  .object({
    commerceEventId: z.string().trim().min(1),
    current: commerceReceiptSchema,
    history: z.array(commerceReceiptSchema),
  })
  .strict();

const receiptFileSchema = z
  .object({
    version: z.literal("1.0"),
    entries: z.array(receiptEntrySchema),
  })
  .strict();

export class FileReceiptStore {
  constructor(
    readonly filePath = resolve(process.cwd(), "data/commerce-receipts.json"),
  ) {}

  get(commerceEventId: string): CommerceReceipt | undefined {
    return this.read().entries.find((entry) => entry.commerceEventId === commerceEventId)
      ?.current;
  }

  history(commerceEventId: string): CommerceReceipt[] {
    const entry = this.read().entries.find(
      (candidate) => candidate.commerceEventId === commerceEventId,
    );
    return entry ? [...entry.history, entry.current] : [];
  }

  create(input: unknown): CommerceReceipt {
    const receipt = buildCommerceReceipt(input);
    const file = this.read();
    const existing = file.entries.find(
      (entry) => entry.commerceEventId === receipt.commerceEventId,
    );
    if (existing) {
      if (existing.current.receiptHash === receipt.receiptHash) return existing.current;
      throw new Error(`Receipt already exists for ${receipt.commerceEventId}`);
    }

    file.entries.push({
      commerceEventId: receipt.commerceEventId,
      current: receipt,
      history: [],
    });
    this.write(file);
    return receipt;
  }

  transition(
    commerceEventId: string,
    transition: ReceiptTransition,
  ): CommerceReceipt {
    const file = this.read();
    const entry = file.entries.find(
      (candidate) => candidate.commerceEventId === commerceEventId,
    );
    if (!entry) throw new Error(`Unknown receipt: ${commerceEventId}`);

    const next = transitionCommerceReceipt(entry.current, transition);
    if (next.receiptHash === entry.current.receiptHash) return entry.current;
    entry.history.push(entry.current);
    entry.current = next;
    this.write(file);
    return next;
  }

  private read() {
    if (!existsSync(this.filePath)) {
      return receiptFileSchema.parse({ version: "1.0", entries: [] });
    }
    return receiptFileSchema.parse(JSON.parse(readFileSync(this.filePath, "utf8")));
  }

  private write(file: z.infer<typeof receiptFileSchema>) {
    mkdirSync(dirname(this.filePath), { recursive: true });
    const temporaryPath = `${this.filePath}.tmp`;
    writeFileSync(temporaryPath, `${JSON.stringify(file, null, 2)}\n`);
    renameSync(temporaryPath, this.filePath);
  }
}