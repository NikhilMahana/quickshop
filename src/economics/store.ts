import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { z } from "zod";
import {
  incentiveClaimRecordSchema,
  type IncentiveClaimRecord,
  type IncentiveClaimStore,
} from "./contracts.js";

const claimFileSchema = z
  .object({ version: z.literal("1.0"), claims: z.array(incentiveClaimRecordSchema) })
  .strict();

export class FileIncentiveClaimStore implements IncentiveClaimStore {
  constructor(
    readonly filePath = resolve(process.cwd(), "data/incentive-claims.json"),
  ) {}

  async get(commerceEventId: string) {
    return this.read().claims.find((claim) => claim.input.commerceEventId === commerceEventId);
  }

  async put(record: IncentiveClaimRecord) {
    const parsed = incentiveClaimRecordSchema.parse(record);
    const file = this.read();
    const index = file.claims.findIndex(
      (claim) => claim.input.commerceEventId === parsed.input.commerceEventId,
    );
    if (index === -1) file.claims.push(parsed);
    else file.claims[index] = parsed;
    mkdirSync(dirname(this.filePath), { recursive: true });
    const temporary = `${this.filePath}.tmp`;
    writeFileSync(temporary, `${JSON.stringify(file, null, 2)}\n`);
    renameSync(temporary, this.filePath);
  }

  private read() {
    if (!existsSync(this.filePath)) {
      return claimFileSchema.parse({ version: "1.0", claims: [] });
    }
    return claimFileSchema.parse(JSON.parse(readFileSync(this.filePath, "utf8")));
  }
}

export class InMemoryIncentiveClaimStore implements IncentiveClaimStore {
  private readonly records = new Map<string, IncentiveClaimRecord>();
  async get(commerceEventId: string) {
    return this.records.get(commerceEventId);
  }
  async put(record: IncentiveClaimRecord) {
    this.records.set(record.input.commerceEventId, structuredClone(record));
  }
}