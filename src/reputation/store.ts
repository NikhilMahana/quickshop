import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { z } from "zod";
import { receiptHashSchema } from "../receipts/contracts.js";
import {
  economicEventStateSchema,
  reputationEventSchema,
  type ReputationMetrics,
} from "./contracts.js";
import { ReputationIndexer } from "./indexer.js";

const publicationSchema = z
  .object({
    eventId: receiptHashSchema,
    transactionHash: receiptHashSchema,
    publishedAt: z.string().datetime({ offset: true }),
  })
  .strict();

const reputationFileSchema = z
  .object({
    version: z.literal("1.0"),
    states: z.array(economicEventStateSchema),
    events: z.array(reputationEventSchema),
    publications: z.array(publicationSchema),
  })
  .strict();

export class FileReputationStore {
  constructor(
    readonly filePath = resolve(process.cwd(), "data/reputation-history.json"),
  ) {}

  ingest(receipt: unknown) {
    const file = this.read();
    const indexer = new ReputationIndexer(file.states, file.events);
    const result = indexer.ingest(receipt);
    const snapshot = indexer.snapshot();
    this.write({ ...file, ...snapshot });
    return result;
  }

  metrics(agentId: number): ReputationMetrics {
    const file = this.read();
    return new ReputationIndexer(file.states, file.events).metrics(agentId);
  }

  event(eventId: string) {
    return this.read().events.find((event) => event.eventId === eventId);
  }

  publication(eventId: string) {
    return this.read().publications.find((item) => item.eventId === eventId);
  }

  markPublished(input: z.infer<typeof publicationSchema>) {
    const publication = publicationSchema.parse(input);
    const file = this.read();
    const existing = file.publications.find((item) => item.eventId === publication.eventId);
    if (existing) {
      if (existing.transactionHash !== publication.transactionHash) {
        throw new Error("Reputation event already published with another transaction");
      }
      return existing;
    }
    file.publications.push(publication);
    this.write(file);
    return publication;
  }

  private read() {
    if (!existsSync(this.filePath)) {
      return reputationFileSchema.parse({
        version: "1.0",
        states: [],
        events: [],
        publications: [],
      });
    }
    return reputationFileSchema.parse(JSON.parse(readFileSync(this.filePath, "utf8")));
  }

  private write(file: z.infer<typeof reputationFileSchema>) {
    mkdirSync(dirname(this.filePath), { recursive: true });
    const temporaryPath = `${this.filePath}.tmp`;
    writeFileSync(temporaryPath, `${JSON.stringify(file, null, 2)}\n`);
    renameSync(temporaryPath, this.filePath);
  }
}