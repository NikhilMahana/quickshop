import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import solc from "solc";

const sourcePath = resolve("contracts/CashbackCreditVault.sol");
const source = readFileSync(sourcePath, "utf8");
const input = {
  language: "Solidity",
  sources: {
    "CashbackCreditVault.sol": { content: source },
  },
  settings: {
    optimizer: { enabled: true, runs: 200 },
    outputSelection: {
      "*": { "*": ["abi", "evm.bytecode.object", "evm.deployedBytecode.object"] },
    },
  },
};

const output = JSON.parse(solc.compile(JSON.stringify(input))) as {
  errors?: Array<{ severity: string; formattedMessage: string }>;
  contracts?: Record<
    string,
    Record<
      string,
      {
        abi: unknown[];
        evm: { bytecode: { object: string }; deployedBytecode: { object: string } };
      }
    >
  >;
};

const errors = output.errors ?? [];
for (const error of errors) console.error(error.formattedMessage);
if (errors.some((error) => error.severity === "error")) process.exit(1);

const contract = output.contracts?.["CashbackCreditVault.sol"]?.CashbackCreditVault;
if (!contract?.evm.bytecode.object) throw new Error("CashbackCreditVault bytecode missing");

const artifact = {
  contractName: "CashbackCreditVault",
  compilerVersion: solc.version(),
  abi: contract.abi,
  bytecode: `0x${contract.evm.bytecode.object}`,
  deployedBytecode: `0x${contract.evm.deployedBytecode.object}`,
};

mkdirSync(resolve("artifacts"), { recursive: true });
writeFileSync(
  resolve("artifacts/CashbackCreditVault.json"),
  `${JSON.stringify(artifact, null, 2)}\n`,
);
console.log(
  `Compiled ${artifact.contractName} with ${artifact.compilerVersion} (${contract.evm.bytecode.object.length / 2} bytes)`,
);