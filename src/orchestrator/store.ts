import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { z } from "zod";
import { orchestratorResultSchema, type OrchestratorResult, type OrchestratorStore } from "./contracts.js";

export class InMemoryOrchestratorStore implements OrchestratorStore {
  private readonly runs = new Map<string, OrchestratorResult>();
  async get(intentId: string) { return this.runs.get(intentId); }
  async put(result: OrchestratorResult) { this.runs.set(result.intentId, structuredClone(result)); }
}

const fileSchema = z.object({ version: z.literal("1.0"), runs: z.array(orchestratorResultSchema) });

export class FileOrchestratorStore implements OrchestratorStore {
  constructor(readonly filePath = resolve("data/orchestrator-runs.json")) {}
  async get(intentId: string) { return this.read().runs.find((run) => run.intentId === intentId); }
  async put(result: OrchestratorResult) {
    const parsed = orchestratorResultSchema.parse(result);
    const file = this.read();
    const index = file.runs.findIndex((run) => run.intentId === parsed.intentId);
    if (index === -1) file.runs.push(parsed); else file.runs[index] = parsed;
    mkdirSync(dirname(this.filePath), { recursive: true });
    const temporary = `${this.filePath}.tmp`;
    writeFileSync(temporary, `${JSON.stringify(file, null, 2)}\n`);
    renameSync(temporary, this.filePath);
  }
  private read() {
    if (!existsSync(this.filePath)) return fileSchema.parse({ version: "1.0", runs: [] });
    return fileSchema.parse(JSON.parse(readFileSync(this.filePath, "utf8")));
  }
}