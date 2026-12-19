import { readFileSync, writeFileSync } from "node:fs";
import { createPublicClient, createWalletClient, http, type Abi, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { monadTestnet } from "../src/wallets/chains.js";

const deployer = JSON.parse(readFileSync(".cashback.deployer.json", "utf8")) as {
  privateKey: Hex;
};
const account = privateKeyToAccount(deployer.privateKey);
const transport = http(process.env.MONAD_RPC_URL ?? monadTestnet.rpcUrls.default.http[0]);
const publicClient = createPublicClient({ chain: monadTestnet, transport });
const walletClient = createWalletClient({ chain: monadTestnet, transport, account });

async function deploy(contractName: string) {
  const artifact = JSON.parse(readFileSync(`artifacts/${contractName}.json`, "utf8")) as {
    abi: Abi;
    bytecode: Hex;
  };
  const hash = await walletClient.deployContract({
    abi: artifact.abi,
    bytecode: artifact.bytecode,
    args: [account.address],
  });
  console.log(`${contractName} deployment tx: ${hash}`);
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success" || !receipt.contractAddress) {
    throw new Error(`${contractName} deployment failed`);
  }
  return { address: receipt.contractAddress, deploymentTransaction: hash };
}

const receiptRegistry = await deploy("CommerceReceiptRegistry");
const capacityRegistry = await deploy("AgentCapacityRegistry");
const deployment = {
  network: "monad-testnet",
  chainId: 10143,
  operator: account.address,
  commerceReceiptRegistry: receiptRegistry,
  agentCapacityRegistry: capacityRegistry,
};
writeFileSync("data/phase9-deployment.json", `${JSON.stringify(deployment, null, 2)}\n`);
console.log(JSON.stringify(deployment, null, 2));