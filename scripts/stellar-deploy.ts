// Deploys the samehere treasury contract to Stellar TESTNET and creates one reference instance.
//   pnpm tsx scripts/stellar-deploy.ts            (wasm must be built: see contracts/README.md)
// Uses a throwaway testnet key kept in .keys/stellar-deployer.json (ignored by Git, funded by friendbot). Never mainnet.
import fs from "node:fs";
import path from "node:path";
import { Address, Keypair, Operation, StrKey, hash } from "@stellar/stellar-sdk";
import { KeypairStellarWallet } from "../src/chain/stellar/keypairWallet";
import { DEFAULT_SOROBAN_RPC, USDC_TESTNET, callOp, invoke, sacAddress, scAddress, scU32, server } from "../src/chain/stellar/common";
import { xdr } from "@stellar/stellar-sdk";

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
    console.log("funded deployer with friendbot");
  }
  const wallet = new KeypairStellarWallet(kp);
  const wasm = fs.readFileSync(WASM);
  const wasmHash = Buffer.from(hash(wasm)).toString("hex");
  await invoke(srv, wallet, Operation.uploadContractWasm({ wasm }));
  console.log("wasm uploaded, hash:", wasmHash);
  const created = await invoke(srv, wallet, Operation.createCustomContract({ address: new Address(kp.publicKey()), wasmHash: Buffer.from(wasmHash, "hex"), salt: Buffer.from(Keypair.random().rawPublicKey()) }));
  const contractId = Address.fromScVal(created.returnValue!).toString();
  if (!StrKey.isValidContract(contractId)) throw new Error("bad contract id");
  const sac = sacAddress(`${USDC_TESTNET.code}-${USDC_TESTNET.issuer}`);
  const init = await invoke(srv, wallet, callOp(contractId, "initialize", [xdr.ScVal.scvVec([scAddress(kp.publicKey())]), scU32(1), scAddress(sac), scU32(2), scU32(3)]));
  console.log(JSON.stringify({ network: "testnet", wasmHash, contractId, usdcSac: sac, deployer: kp.publicKey(), initTx: init.hash }, null, 2));
}
main().catch((e) => { console.error(e); process.exit(1); });
