// The sponsor pays the network fee of every wallet transaction, so people never need XLM. It is a throwaway TESTNET account (TESTNET_FUNDER_SECRET).
// Its only power is being the SOURCE of a transaction: it never authorizes anything else. What it accepts is deliberately narrow:
//  - invoke a contract function, with authorization entries signed by OTHER addresses (the person's passkey wallet). An entry that would be
//    authorized by the sponsor itself (source-account credentials, or its own address) is refused: otherwise a caller could spend the sponsor's funds.
//  - deploy a person's passkey wallet (one fixed, public contract; checked field by field).
//  - deploy an empty treasury (the sponsor is the deployer; the person's wallet then initializes it).
// Uses stellar-sdk-16 (the same SDK passkey-kit uses): its XDR API is the classic one; only base64 strings cross to the rest of the app.
// Server only. Testnet only.
import {
  Account, Address, BASE_FEE, Keypair, Operation, TransactionBuilder, hash, rpc, scValToNative, xdr,
} from "stellar-sdk-16";
import { TESTNET_PASSPHRASE } from "@/chain/stellar/common";

export const WALLET_WASM_HASH = "97ce047884106b1c6c3bb40b8973cc48db1c4dad95c9e20462bf2c701daa764e";
export const MAX_AUTH_ENTRIES = 8;
const MAX_FEE = "2000000"; // 0.2 XLM per transaction, at most

export class SponsorError extends Error {
  constructor(message: string, readonly code: "not_configured" | "refused" | "network" | "failed") { super(message); this.name = "SponsorError"; }
}

export interface SponsorConfig { funderSecret: string; rpcUrl: string; treasuryWasmHash?: string; }
export interface Sent { hash: string; ledger: number; returnValue: string | null }

export const funderFromEnv = (env: Record<string, string | undefined> = process.env): Keypair | null => {
  const s = env.TESTNET_FUNDER_SECRET?.trim();
  return s && /^S[A-Z2-7]{55}$/.test(s) ? Keypair.fromSecret(s) : null;
};

const isAddressCreds = (e: xdr.SorobanAuthorizationEntry) => e.credentials().switch().name.startsWith("sorobanCredentialsAddress");

/** Throws unless `auth` is fit to be sent with the sponsor as the source. Exported for tests. */
export function assertSafeAuth(auth: xdr.SorobanAuthorizationEntry[], sponsor: string): void {
  if (auth.length > MAX_AUTH_ENTRIES) throw new SponsorError("Too many authorization entries", "refused");
  for (const e of auth) {
    if (!isAddressCreds(e)) throw new SponsorError("The sponsor never authorizes anything: source-account authorization is refused", "refused");
    const who = Address.fromScAddress(e.credentials().address().address()).toString();
    if (who === sponsor) throw new SponsorError("The sponsor never authorizes anything", "refused");
  }
}

async function send(cfg: SponsorConfig, func: xdr.HostFunction, auth: xdr.SorobanAuthorizationEntry[]): Promise<Sent> {
  const kp = Keypair.fromSecret(cfg.funderSecret);
  const srv = new rpc.Server(cfg.rpcUrl, { allowHttp: false });
  try {
    const acc = await srv.getAccount(kp.publicKey());
    const tx = new TransactionBuilder(new Account(acc.accountId(), acc.sequenceNumber()), { fee: BASE_FEE, networkPassphrase: TESTNET_PASSPHRASE })
      .addOperation(Operation.invokeHostFunction({ func, auth })).setTimeout(60).build();
    const sim = await srv.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim)) throw new SponsorError(`The network refused the call: ${sim.error}`, "failed");
    const ready = rpc.assembleTransaction(tx, sim).build(); // keeps the authorization entries it was given, adds the resources
    if (BigInt(ready.fee) > BigInt(MAX_FEE)) throw new SponsorError("The fee is higher than the sponsor allows", "refused");
    ready.sign(kp);
    const sent = await srv.sendTransaction(ready);
    if (sent.status === "ERROR") throw new SponsorError("The network refused the transaction", "failed");
    const done = await srv.pollTransaction(sent.hash, { attempts: 40 });
    if (done.status !== rpc.Api.GetTransactionStatus.SUCCESS) throw new SponsorError(`The transaction ${sent.hash} did not succeed (${done.status})`, "failed");
    return { hash: sent.hash, ledger: done.ledger, returnValue: done.returnValue ? done.returnValue.toXDR("base64") : null };
  } catch (e) {
    if (e instanceof SponsorError) throw e;
    throw new SponsorError(e instanceof Error ? e.message : "network error", "network");
  }
}

/** A contract call signed by the person's wallet (base64 XDR in, the result out). */
export async function sponsorInvoke(cfg: SponsorConfig, input: { func: string; auth: string[] }): Promise<Sent> {
  let func: xdr.HostFunction; let auth: xdr.SorobanAuthorizationEntry[];
  try {
    func = xdr.HostFunction.fromXDR(input.func, "base64");
    auth = input.auth.map((a) => xdr.SorobanAuthorizationEntry.fromXDR(a, "base64"));
  } catch { throw new SponsorError("Malformed call", "refused"); }
  if (func.switch().name !== "hostFunctionTypeInvokeContract") throw new SponsorError("Only contract calls can be sponsored", "refused");
  assertSafeAuth(auth, Keypair.fromSecret(cfg.funderSecret).publicKey());
  return send(cfg, func, auth);
}

/** An empty treasury: the sponsor is the deployer. The person's wallet then calls `initialize`. */
export async function sponsorDeployTreasury(cfg: SponsorConfig): Promise<{ contractId: string; sent: Sent }> {
  if (!cfg.treasuryWasmHash || !/^[0-9a-f]{64}$/.test(cfg.treasuryWasmHash)) throw new SponsorError("The treasury contract is not configured", "not_configured");
  const kp = Keypair.fromSecret(cfg.funderSecret);
  const func = xdr.HostFunction.hostFunctionTypeCreateContractV2(new xdr.CreateContractArgsV2({
    contractIdPreimage: xdr.ContractIdPreimage.contractIdPreimageFromAddress(new xdr.ContractIdPreimageFromAddress({ address: new Address(kp.publicKey()).toScAddress(), salt: Buffer.from(hash(Buffer.from(Keypair.random().rawPublicKey()))) })),
    executable: xdr.ContractExecutable.contractExecutableWasm(Buffer.from(cfg.treasuryWasmHash, "hex")), constructorArgs: [],
  }));
  // the deployer is the sponsor itself: its authorization is the transaction signature (source-account credentials), added by the simulation
  const srv = new rpc.Server(cfg.rpcUrl, { allowHttp: false });
  try {
    const acc = await srv.getAccount(kp.publicKey());
    const tx = new TransactionBuilder(new Account(acc.accountId(), acc.sequenceNumber()), { fee: BASE_FEE, networkPassphrase: TESTNET_PASSPHRASE })
      .addOperation(Operation.invokeHostFunction({ func, auth: [] })).setTimeout(60).build();
    const sim = await srv.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim)) throw new SponsorError(`The network refused the call: ${sim.error}`, "failed");
    const ready = rpc.assembleTransaction(tx, sim).build();
    ready.sign(kp);
    const sent = await srv.sendTransaction(ready);
    if (sent.status === "ERROR") throw new SponsorError("The network refused the transaction", "failed");
    const done = await srv.pollTransaction(sent.hash, { attempts: 40 });
    if (done.status !== rpc.Api.GetTransactionStatus.SUCCESS || !done.returnValue) throw new SponsorError(`The transaction ${sent.hash} did not succeed (${done.status})`, "failed");
    return { contractId: Address.fromScVal(done.returnValue).toString(), sent: { hash: sent.hash, ledger: done.ledger, returnValue: done.returnValue.toXDR("base64") } };
  } catch (e) {
    if (e instanceof SponsorError) throw e;
    throw new SponsorError(e instanceof Error ? e.message : "network error", "network");
  }
}

export interface WalletDeploy { keyId: string; publicKeyHex: string; contractId: string; deployer: string; signedTx: string }

/**
 * Checks, field by field, that `signedTx` (made by passkey-kit in the browser) deploys exactly ONE passkey wallet: the fixed wallet contract,
 * from the kit's public deployer, with the salt of this credential, the address the browser claims, and this credential as its first signer.
 * Then it sends the same deployment, paid by the sponsor. `deriveAddress` is passkey-kit's own derivation.
 */
export async function sponsorDeployWallet(cfg: SponsorConfig, input: WalletDeploy, deriveAddress: (keyId: Buffer, deployer: string, passphrase: string) => string): Promise<Sent> {
  let op: xdr.Operation;
  try {
    const tx = TransactionBuilder.fromXDR(input.signedTx, TESTNET_PASSPHRASE);
    const ops = "operations" in tx ? tx.operations : [];
    if (ops.length !== 1 || ops[0].type !== "invokeHostFunction") throw new Error("one operation expected");
    op = ops[0] as unknown as xdr.Operation;
  } catch { throw new SponsorError("Malformed wallet deployment", "refused"); }
  const parsed = op as unknown as { func: xdr.HostFunction; auth?: xdr.SorobanAuthorizationEntry[] };
  const func = parsed.func;
  const auth = parsed.auth ?? [];
  if (func.switch().name !== "hostFunctionTypeCreateContractV2") throw new SponsorError("Not a wallet deployment", "refused");
  const args = func.createContractV2();
  const preimage = args.contractIdPreimage();
  if (preimage.switch().name !== "contractIdPreimageFromAddress") throw new SponsorError("Not a wallet deployment", "refused");
  const fromAddr = preimage.fromAddress();
  const deployer = Address.fromScAddress(fromAddr.address()).toString();
  const exec = args.executable();
  if (exec.switch().name !== "contractExecutableWasm" || exec.wasmHash().toString("hex") !== WALLET_WASM_HASH) throw new SponsorError("Not the samehere wallet contract", "refused");
  if (deployer !== input.deployer) throw new SponsorError("Unexpected deployer", "refused");
  const keyId = Buffer.from(input.keyId, "base64url");
  if (keyId.length < 16 || keyId.length > 128 || !fromAddr.salt().equals(Buffer.from(hash(keyId)))) throw new SponsorError("The credential does not match the wallet", "refused");
  if (deriveAddress(keyId, deployer, TESTNET_PASSPHRASE) !== input.contractId) throw new SponsorError("The wallet address does not match the credential", "refused");
  const ctor = args.constructorArgs();
  const flat = JSON.stringify(ctor.map((a) => scValToNative(a), (_k: string, v: unknown) => (typeof v === "bigint" ? v.toString() : Buffer.isBuffer(v) || v instanceof Uint8Array ? `hex:${Buffer.from(v).toString("hex")}` : v)));
  if (!flat.includes(`hex:${Buffer.from(keyId).toString("hex")}`) || !flat.includes(`hex:${input.publicKeyHex}`)) throw new SponsorError("The first signer is not this credential", "refused");
  // the only authorization is the deployer's (the kit's public deployer): never the sponsor's
  assertSafeAuth(auth, Keypair.fromSecret(cfg.funderSecret).publicKey());
  return send(cfg, func, auth);
}
