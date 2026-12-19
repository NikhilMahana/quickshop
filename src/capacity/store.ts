import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { z } from "zod";
import { capacityEvaluationSchema, type CapacityEvaluation } from "./contracts.js";

const capacityEntrySchema = z
  .object({
    agentId: z.number().int().positive(),
    current: capacityEvaluationSchema,
    history: z.array(capacityEvaluationSchema),
  })
  .strict();

const capacityFileSchema = z
  .object({
    version: z.literal("1.0"),
    entries: z.array(capacityEntrySchema),
  })
  .strict();

export class FileCapacityStore {
  constructor(
    readonly filePath = resolve(process.cwd(), "data/agent-capacity.json"),
  ) {}

  get(agentId: number): CapacityEvaluation | undefined {
    return this.read().entries.find((entry) => entry.agentId === agentId)?.current;
  }

  history(agentId: number): CapacityEvaluation[] {
    const entry = this.read().entries.find((candidate) => candidate.agentId === agentId);
    return entry ? [...entry.history, entry.current] : [];
  }

  put(input: unknown): CapacityEvaluation {
    const evaluation = capacityEvaluationSchema.parse(input);
    const file = this.read();
    const entry = file.entries.find((candidate) => candidate.agentId === evaluation.agentId);
    if (!entry) {
      file.entries.push({ agentId: evaluation.agentId, current: evaluation, history: [] });
      this.write(file);
      return evaluation;
    }
    if (entry.current.evidenceHash === evaluation.evidenceHash) return entry.current;
    if (Date.parse(evaluation.evaluatedAt) < Date.parse(entry.current.evaluatedAt)) {
      throw new Error("Capacity evaluation cannot move backward in time");
    }
    entry.history.push(entry.current);
    entry.current = evaluation;
    this.write(file);
    return evaluation;
  }

  private read() {
    if (!existsSync(this.filePath)) {
      return capacityFileSchema.parse({ version: "1.0", entries: [] });
    }
    return capacityFileSchema.parse(JSON.parse(readFileSync(this.filePath, "utf8")));
  }

  private write(file: z.infer<typeof capacityFileSchema>) {
    mkdirSync(dirname(this.filePath), { recursive: true });
    const temporaryPath = `${this.filePath}.tmp`;
    writeFileSync(temporaryPath, `${JSON.stringify(file, null, 2)}\n`);
    renameSync(temporaryPath, this.filePath);
  }
}