import { writeFileSync, existsSync } from "node:fs";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";

const path = ".cashback.deployer.json";
if (existsSync(path)) {
  throw new Error(`${path} already exists; refusing to replace its signer`);
}

const privateKey = generatePrivateKey();
const account = privateKeyToAccount(privateKey);
writeFileSync(
  path,
  `${JSON.stringify({ address: account.address, privateKey }, null, 2)}\n`,
  { mode: 0o600 },
);

console.log(`Cashback deployer created: ${account.address}`);
console.log("Private key saved locally in ignored .cashback.deployer.json");
console.log("Fund this address with Monad testnet MON: https://faucet.monad.xyz");