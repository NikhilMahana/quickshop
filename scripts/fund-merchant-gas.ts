import { createWalletClient, createPublicClient, http, parseEther } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { loadWalletBundle } from "../src/wallets/store.js";
import { monadTestnet } from "../src/wallets/chains.js";

async function main() {
  const bundle = loadWalletBundle();
  const agent = bundle.wallets.find((w) => w.role === "agent")!;
  const targets = bundle.wallets.filter((w) => w.role !== "agent");
  const account = privateKeyToAccount(agent.privateKey);
  const publicClient = createPublicClient({ chain: monadTestnet, transport: http() });
  const walletClient = createWalletClient({ account, chain: monadTestnet, transport: http() });

  for (const t of targets) {
    const bal = await publicClient.getBalance({ address: t.address });
    if (bal > parseEther("0.2")) {
      console.log(`skip ${t.label}: already has MON`);
      continue;
    }
    const hash = await walletClient.sendTransaction({
      to: t.address,
      value: parseEther("0.5"),
    });
    await publicClient.waitForTransactionReceipt({ hash });
    console.log(`funded ${t.label} 0.5 MON → ${hash}`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
