import { existsSync, readFileSync } from "node:fs";
import { privateKeyToAccount } from "viem/accounts";
import { createPublicClient, createWalletClient, http, type Abi, type Hex } from "viem";
import { monadTestnet, MONAD_TESTNET_USDC } from "../src/wallets/chains.js";
import { loadPublicWalletBundle, loadWalletBundle } from "../src/wallets/store.js";

const artifact = JSON.parse(
  readFileSync("artifacts/CashbackCreditVault.json", "utf8"),
) as { abi: Abi; bytecode: Hex };
function deploymentPrivateKey(): Hex {
  const fromEnvironment = process.env.CASHBACK_DEPLOYER_PRIVATE_KEY as Hex | undefined;
  if (fromEnvironment) return fromEnvironment;
  if (existsSync(".cashback.deployer.json")) {
    return (JSON.parse(readFileSync(".cashback.deployer.json", "utf8")) as {
      privateKey: Hex;
    }).privateKey;
  }
  if (existsSync(".wallets.monad.json")) {
    const agentWallet = loadWalletBundle().wallets.find((wallet) => wallet.role === "agent");
    if (agentWallet) return agentWallet.privateKey;
  }
  throw new Error(
    "No deployer signer. Run: npm run cashback:deployer:create, then fund the printed address with testnet MON.",
  );
}

const account = privateKeyToAccount(deploymentPrivateKey());
const wa1 = loadPublicWalletBundle().wallets.find((wallet) => wallet.role === "agent");
if (!wa1) throw new Error("Wa1 public address is missing");
const transport = http(process.env.MONAD_RPC_URL ?? monadTestnet.rpcUrls.default.http[0]);
const publicClient = createPublicClient({ chain: monadTestnet, transport });
const walletClient = createWalletClient({ chain: monadTestnet, transport, account });

const hash = await walletClient.deployContract({
  abi: artifact.abi,
  bytecode: artifact.bytecode,
  args: [MONAD_TESTNET_USDC, account.address],
});
console.log(`deployment tx: ${hash}`);
const receipt = await publicClient.waitForTransactionReceipt({ hash });
if (receipt.status !== "success" || !receipt.contractAddress) {
  throw new Error("CashbackCreditVault deployment failed");
}
console.log(`CashbackCreditVault: ${receipt.contractAddress}`);
console.log(`operator: ${account.address}`);
console.log(`Wa1 beneficiary: ${wa1.address}`);