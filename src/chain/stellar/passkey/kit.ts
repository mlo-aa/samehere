// The ONE place the browser touches passkey-kit. The kit needs stellar-sdk 16 (see .pnpmfile.cjs), the app uses 17, so objects never cross:
// only base64 XDR strings and plain data go in and out. Client only (it opens the WebAuthn prompts).
import { Address, rpc, xdr, Account, Keypair, Operation, TransactionBuilder, BASE_FEE } from "stellar-sdk-16";
import type { PasskeyKit } from "passkey-kit";
import { STELLAR_RPC_URL } from "@/lib/supabase/env";
import { TESTNET_PASSPHRASE } from "../common";
import { errorLine, walletLog } from "./diag";

export const WALLET_WASM_HASH = "97ce047884106b1c6c3bb40b8973cc48db1c4dad95c9e20462bf2c701daa764e";
const APP_NAME = "samehere";

export interface Rp { id: string; origin: string }
export interface StoredWallet { wallet: string; credentialId: string; creationTx: string | null; creationLedger: number | null; birthWasmHash: string | null }
export interface Sent { hash: string; ledger: number; returnValue: string | null }

async function json<T>(res: Response): Promise<T> {
  const body = (await res.json().catch(() => ({}))) as T & { error?: string; code?: string };
  if (!res.ok) throw Object.assign(new Error(body.error ?? `HTTP ${res.status}`), { code: body.code, status: res.status });
  return body;
}
const post = <T,>(url: string, body?: unknown) => fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) }).then((r) => json<T>(r));

export async function loadServerState(): Promise<{ rp: Rp; stored: StoredWallet | null; verified: boolean }> {
  const r = await json<{ rp: Rp; wallet: string | null; credentialId?: string; verified?: boolean; creationTx?: string | null; creationLedger?: number | null; birthWasmHash?: string | null }>(await fetch("/api/wallet/link", { cache: "no-store" }));
  return { rp: r.rp, verified: !!r.verified, stored: r.wallet && r.credentialId ? { wallet: r.wallet, credentialId: r.credentialId, creationTx: r.creationTx ?? null, creationLedger: r.creationLedger ?? null, birthWasmHash: r.birthWasmHash ?? null } : null };
}

/** `phone` asks the browser for the "use your phone (QR code)" option first: for a device that does not hold the person's passkey. */
export async function makeKit(rp: Rp, opts: { phone?: boolean } = {}): Promise<PasskeyKit> {
  const { PasskeyKit } = await import("passkey-kit");
  const sw = await import("@simplewebauthn/browser");
  const WebAuthn = {
    startRegistration: sw.startRegistration,
    startAuthentication: ({ optionsJSON }: { optionsJSON: Parameters<typeof sw.startAuthentication>[0]["optionsJSON"] }) =>
      sw.startAuthentication({ optionsJSON: opts.phone ? ({ ...optionsJSON, hints: ["hybrid"] } as typeof optionsJSON) : optionsJSON }),
  };
  return new PasskeyKit({ rpcUrl: STELLAR_RPC_URL, networkPassphrase: TESTNET_PASSPHRASE, walletWasmHash: WALLET_WASM_HASH, rpId: rp.id, allowedOrigins: [rp.origin], WebAuthn: WebAuthn as unknown as NonNullable<ConstructorParameters<typeof PasskeyKit>[0]["WebAuthn"]> });
}

/** New person: Face ID / fingerprint makes the passkey, the kit prepares the deployment, the server deploys it and pays. */
export async function createPasskeyWallet(kit: PasskeyKit, userLabel: string): Promise<StoredWallet> {
  walletLog("create: asking for a new passkey");
  const created = await kit.createWallet(APP_NAME, userLabel);
  walletLog("create: passkey made", { contractId: created.contractId, keyId: created.keyIdBase64.slice(0, 12) });
  const publicKeyHex = Buffer.from(created.publicKey).toString("hex");
  const res = await post<{ wallet: string; tx: string; ledger: number }>("/api/wallet/create", {
    keyId: created.keyIdBase64, publicKeyHex, contractId: created.contractId, deployer: kit.deployerPublicKey, signedTx: created.signedTx,
  });
  walletLog("create: deployed", { tx: res.tx, ledger: res.ledger });
  await kit.confirmWalletCreation(created, res.tx);
  return { wallet: res.wallet, credentialId: created.keyIdBase64, creationTx: res.tx, creationLedger: res.ledger, birthWasmHash: WALLET_WASM_HASH };
}

/** Existing person (this or another device): the passkey opens the wallet the server already knows. No indexer: the birth data comes from our own database. */
export async function openPasskeyWallet(kit: PasskeyKit, stored: StoredWallet): Promise<{ contractId: string; keyId: string }> {
  walletLog("open: asking for the passkey", { wallet: stored.wallet });
  const conn = await kit.connectWallet({
    keyId: stored.credentialId,
    getWalletCandidates: async () => ({
      schema: 2 as const, complete: true as const, indexedThroughLedger: stored.creationLedger ?? 0,
      candidates: stored.creationTx && stored.creationLedger ? [{ contractId: stored.wallet, birthWasmHash: stored.birthWasmHash ?? WALLET_WASM_HASH, creationTransactionHash: stored.creationTx, creationLedger: stored.creationLedger }] : [],
    }),
  });
  if (conn.contractId !== stored.wallet) throw new Error("This passkey opens a different wallet than the one saved for your account");
  walletLog("open: connected", { contractId: conn.contractId });
  return { contractId: conn.contractId, keyId: conn.keyIdBase64 };
}

/** The server's proof step: one assertion over a one-time challenge, verified against the public key saved at creation. */
export async function proveControl(rp: Rp, credentialId: string): Promise<void> {
  const { startAuthentication } = await import("@simplewebauthn/browser");
  const { challenge } = await post<{ challenge: string }>("/api/wallet/challenge");
  const assertion = await startAuthentication({ optionsJSON: { challenge, rpId: rp.id, allowCredentials: [{ id: credentialId, type: "public-key" }], userVerification: "required", timeout: 60_000 } });
  await post("/api/wallet/link", { challenge, assertion });
  walletLog("link: verified by the server");
}

/** Records the call's footprint (simulation, throwaway source), has the passkey sign the wallet's authorization, and lets the server send it and pay. */
export async function sendAsWallet(kit: PasskeyKit, wallet: string, opXdr: string): Promise<Sent> {
  const op = xdr.Operation.fromXDR(opXdr, "base64");
  const body = op.body();
  if (body.switch().name !== "invokeHostFunction") throw new Error("Only contract calls can be sent from a passkey wallet");
  const func = body.invokeHostFunctionOp().hostFunction();
  const server = new rpc.Server(STELLAR_RPC_URL, { allowHttp: false });
  const source = new Account(Keypair.random().publicKey(), "0");
  const tx = new TransactionBuilder(source, { fee: BASE_FEE, networkPassphrase: TESTNET_PASSPHRASE }).addOperation(Operation.invokeHostFunction({ func, auth: [] })).setTimeout(60).build();
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw new Error(`The network refused the call: ${sim.error}`);
  const entries = sim.result?.auth ?? [];
  const signed: xdr.SorobanAuthorizationEntry[] = [];
  for (const e of entries) {
    const c = e.credentials();
    if (c.switch().name === "sorobanCredentialsAddress" && Address.fromScAddress(c.address().address()).toString() === wallet) signed.push(await kit.signAuthEntry(e));
    else signed.push(e);
  }
  walletLog("send: signed", { entries: entries.length });
  return post<Sent>("/api/wallet/sponsor", { func: func.toXDR("base64"), auth: signed.map((e) => e.toXDR("base64")) });
}

/** An empty treasury, deployed by samehere (a passkey wallet cannot deploy contracts); the wallet then calls `initialize`. */
export async function deployTreasury(): Promise<string> {
  const r = await post<{ contractId: string }>("/api/wallet/treasury");
  walletLog("treasury: deployed", { contractId: r.contractId });
  return r.contractId;
}

/** Settings: a second passkey (for example the phone) becomes a signer of the same wallet. */
export async function addSecondPasskey(kit: PasskeyKit, label: string): Promise<{ credentialId: string }> {
  walletLog("signer: asking for a second passkey");
  const key = await kit.createKey(APP_NAME, label);
  const { SignerStore } = await import("passkey-kit");
  const tx = await kit.addSecp256r1(key.keyId, key.publicKey, undefined, SignerStore.Persistent);
  await kit.signAdmin(tx);
  const built = tx.built;
  const op = built?.operations[0] as unknown as { func?: xdr.HostFunction; auth?: xdr.SorobanAuthorizationEntry[] } | undefined;
  if (!op?.func) throw new Error("The new passkey could not be prepared");
  await post<Sent>("/api/wallet/sponsor", { func: op.func.toXDR("base64"), auth: (op.auth ?? []).map((e) => e.toXDR("base64")) });
  await post("/api/wallet/signers", { credentialId: key.keyId, publicKeyHex: Buffer.from(key.publicKey).toString("hex"), label });
  walletLog("signer: added", { credentialId: key.keyId.slice(0, 12) });
  return { credentialId: key.keyId };
}

export const describeError = errorLine;
