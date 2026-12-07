// Shared pieces of the Stellar (Soroban) adapter. Testnet only: the passphrase is fixed and mainnet is not reachable from here.
import {
  Account, Address, Asset, BASE_FEE, Contract, Keypair, Networks, StrKey, TransactionBuilder, nativeToScVal, rpc, scValToNative, xdr,
} from "@stellar/stellar-sdk";
import type { AssetRef, WalletPort } from "../port";

export const TESTNET_PASSPHRASE = Networks.TESTNET;
export const DEFAULT_SOROBAN_RPC = "https://soroban-testnet.stellar.org";
export const EXPLORER_BASE = "https://stellar.expert/explorer/testnet";
/** Circle's USDC on Stellar TESTNET (not the mainnet issuer). Trustline required; faucet: https://faucet.circle.com/ */
export const USDC_TESTNET = { code: "USDC", issuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5", decimals: 7 } as const;
export const usdcTestnetAsset = (): AssetRef => ({ code: USDC_TESTNET.code, id: `${USDC_TESTNET.code}-${USDC_TESTNET.issuer}`, decimals: USDC_TESTNET.decimals });

export interface StellarConfig {
  /** Soroban RPC url (testnet). */
  rpcUrl: string;
  /** Hash of the uploaded treasury WASM, needed only to CREATE a treasury. */
  wasmHash?: string;
}

/** AssetRef.id for Stellar is "CODE-ISSUER" (the stellar.expert notation). */
export function parseAssetId(id: string): { code: string; issuer: string } {
  const m = /^([A-Za-z0-9]{1,12})-(G[A-Z2-7]{55})$/.exec(id);
  if (!m || !StrKey.isValidEd25519PublicKey(m[2])) throw new Error(`Invalid Stellar asset id "${id}" (expected CODE-ISSUER)`);
  return { code: m[1], issuer: m[2] };
}
/** The asset's Stellar Asset Contract (SAC) address: where deposits and payments of that asset happen for contract accounts. */
export const sacAddress = (assetId: string): string => { const a = parseAssetId(assetId); return new Asset(a.code, a.issuer).contractId(TESTNET_PASSPHRASE); };

export const isStellarAddress = (a: string): boolean => StrKey.isValidEd25519PublicKey(a) || StrKey.isValidContract(a);
export const isContractId = (a: string): boolean => StrKey.isValidContract(a);

export const server = (cfg: StellarConfig) => new rpc.Server(cfg.rpcUrl, { allowHttp: false });

// ---- ScVal helpers
export const scAddress = (a: string) => new Address(a).toScVal();
export const scU32 = (n: number) => nativeToScVal(n, { type: "u32" });
export const scU64 = (n: string | bigint) => nativeToScVal(BigInt(n), { type: "u64" });
export const scI128 = (n: string | bigint) => nativeToScVal(BigInt(n), { type: "i128" });
export const scMemo = (hex?: string) => {
  if (hex !== undefined && !/^[0-9a-f]{64}$/.test(hex)) throw new Error("The receipt fingerprint must be 64 hex characters (SHA-256)");
  return xdr.ScVal.scvBytes(Buffer.from(hex ?? "0".repeat(64), "hex"));
};
export const scOptionU32 = (n?: number) => (n === undefined ? xdr.ScVal.scvVoid() : scU32(n));
export const fromScVal = (v: xdr.ScVal): unknown => scValToNative(v);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Read-only call: simulate and decode the return value. No account or signature is needed (a throwaway source is enough). */
export async function view(srv: rpc.Server, contractId: string, method: string, args: xdr.ScVal[] = []): Promise<unknown> {
  const source = new Account(Keypair.random().publicKey(), "0");
  const tx = new TransactionBuilder(source, { fee: BASE_FEE, networkPassphrase: TESTNET_PASSPHRASE })
    .addOperation(new Contract(contractId).call(method, ...args)).setTimeout(30).build();
  const sim = await srv.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw new Error(`${method} failed: ${sim.error}`);
  if (!sim.result) throw new Error(`${method} returned nothing`);
  return scValToNative(sim.result.retval);
}

export interface InvokeResult { hash: string; returnValue: xdr.ScVal | undefined }

/**
 * Builds, simulates, has the wallet sign, submits and waits for a Soroban call. The transaction source is the caller's own account,
 * so the contract's `require_auth` is satisfied by the transaction signature itself (no separate auth entry to sign).
 * The wallet gets and returns a base64 XDR string.
 */
export async function invoke(srv: rpc.Server, wallet: WalletPort, op: xdr.Operation, timeoutMs = 60_000): Promise<InvokeResult> {
  if (wallet.invokeOperation) { // a passkey smart wallet: it signs its own authorization and the sponsor sends the call
    const r = await wallet.invokeOperation(op.toXDR("base64"));
    return { hash: r.hash, returnValue: r.returnValue ? xdr.ScVal.fromXDR(r.returnValue, "base64") : undefined };
  }
  const source = await srv.getAccount(wallet.address);
  const tx = new TransactionBuilder(source, { fee: "1000000", networkPassphrase: TESTNET_PASSPHRASE }).addOperation(op).setTimeout(120).build();
  const prepared = await srv.prepareTransaction(tx); // simulates and adds the resources and the auth
  const signedXdr = (await wallet.signTransaction(prepared.toXDR())) as string;
  if (typeof signedXdr !== "string") throw new Error("The wallet did not return a signed transaction");
  const sent = await srv.sendTransaction(TransactionBuilder.fromXDR(signedXdr, TESTNET_PASSPHRASE));
  if (sent.status === "ERROR") throw new Error(`The network refused the transaction: ${String((sent.errorResult as unknown as { result?: { type?: string } } | undefined)?.result?.type ?? "error")}`);
  const start = Date.now();
  for (;;) {
    const r = await srv.getTransaction(sent.hash);
    if (r.status === rpc.Api.GetTransactionStatus.SUCCESS) return { hash: sent.hash, returnValue: r.returnValue };
    if (r.status === rpc.Api.GetTransactionStatus.FAILED) throw new Error(`Transaction ${sent.hash} failed on the network`);
    if (Date.now() - start > timeoutMs) throw new Error(`Timed out waiting for ${sent.hash}`);
    await sleep(1500);
  }
}

export const callOp = (contractId: string, method: string, args: xdr.ScVal[]) => new Contract(contractId).call(method, ...args);
