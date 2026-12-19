import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import solc from "solc";

const contractNames = ["CommerceReceiptRegistry", "AgentCapacityRegistry"] as const;
const sources = Object.fromEntries(
  contractNames.map((contractName) => {
    const fileName = `${contractName}.sol`;
    return [fileName, { content: readFileSync(resolve("contracts", fileName), "utf8") }];
  }),
);

const output = JSON.parse(
  solc.compile(
    JSON.stringify({
      language: "Solidity",
      sources,
      settings: {
        optimizer: { enabled: true, runs: 200 },
        outputSelection: {
          "*": { "*": ["abi", "evm.bytecode.object", "evm.deployedBytecode.object"] },
        },
      },
    }),
  ),
) as {
  errors?: Array<{ severity: string; formattedMessage: string }>;
  contracts?: Record<
    string,
    Record<
      string,
      { abi: unknown[]; evm: { bytecode: { object: string }; deployedBytecode: { object: string } } }
    >
  >;
};

for (const error of output.errors ?? []) console.error(error.formattedMessage);
if (output.errors?.some((error) => error.severity === "error")) process.exit(1);

mkdirSync(resolve("artifacts"), { recursive: true });
for (const contractName of contractNames) {
  const fileName = `${contractName}.sol`;
  const compiled = output.contracts?.[fileName]?.[contractName];
  if (!compiled?.evm.bytecode.object) throw new Error(`${contractName} bytecode missing`);
  const artifact = {
    contractName,
    sourceName: basename(fileName),
    compilerVersion: solc.version(),
    abi: compiled.abi,
    bytecode: `0x${compiled.evm.bytecode.object}`,
    deployedBytecode: `0x${compiled.evm.deployedBytecode.object}`,
  };
  writeFileSync(
    resolve("artifacts", `${contractName}.json`),
    `${JSON.stringify(artifact, null, 2)}\n`,
  );
  console.log(`Compiled ${contractName} (${compiled.evm.bytecode.object.length / 2} bytes)`);
}