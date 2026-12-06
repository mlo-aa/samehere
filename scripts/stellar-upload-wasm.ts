// Uploads the built treasury WASM to Stellar TESTNET and prints its hash (what NEXT_PUBLIC_STELLAR_TREASURY_WASM_HASH must hold).
//   pnpm tsx scripts/stellar-upload-wasm.ts       (wasm must be built: see contracts/README.md)
// Uses the same throwaway testnet key as stellar-deploy.ts (.keys/, ignored by Git, funded by friendbot). Never mainnet.
import fs from "node:fs";
import path from "node:path";
import { Keypair, Operation, hash } from "@stellar/stellar-sdk";
import { KeypairStellarWallet } from "../src/chain/stellar/keypairWallet";
import { DEFAULT_SOROBAN_RPC, invoke, server } from "../src/chain/stellar/common";

const WASM = path.resolve("contracts/target/wasm32v1-none/release/samehere_treasury.wasm");
const KEYFILE = path.resolve(".keys/stellar-deployer.json");

async function main() {
  const rpcUrl = process.env.NEXT_PUBLIC_STELLAR_RPC_URL || DEFAULT_SOROBAN_RPC;
  if (!rpcUrl.includes("testnet")) throw new Error("Refusing to run: this script is for the Stellar TESTNET only");
  fs.mkdirSync(path.dirname(KEYFILE), { recursive: true });
  const kp = fs.existsSync(KEYFILE) ? Keypair.fromSecret(JSON.parse(fs.readFileSync(KEYFILE, "utf8")).secret) : Keypair.random();
  if (!fs.existsSync(KEYFILE)) fs.writeFileSync(KEYFILE, JSON.stringify({ public: kp.publicKey(), secret: kp.secret() }), { mode: 0o600 });
  const srv = server({ rpcUrl });
  try { await srv.getAccount(kp.publicKey()); } catch {
    const r = await fetch(`https://friendbot.stellar.org?addr=${kp.publicKey()}`);
    if (!r.ok) throw new Error(`friendbot said ${r.status}`);
  }
  const wasm = fs.readFileSync(WASM);
  const wasmHash = Buffer.from(hash(wasm)).toString("hex");
  const up = await invoke(srv, new KeypairStellarWallet(kp), Operation.uploadContractWasm({ wasm }));
  console.log(JSON.stringify({ network: "testnet", wasmHash, uploadTx: up.hash }, null, 2));
}
main().catch((e) => { console.error(e); process.exit(1); });
