// Proof of wallet control: the server issues a one-time nonce, the wallet signs a message that binds
// the nonce, the domain and the wallet address, and the server verifies the signature and burns the nonce.
// Without a valid proof nobody becomes an administrator.
import type { ChainReader } from "@/chain/port";

export type ProofPurpose = "register-organization" | "claim-admin" | "link-wallet" | "sign-in";
export const PROOF_TTL_SECONDS = 300;

export class WalletProofError extends Error {
  constructor(message: string, readonly code: "invalid_input" | "nonce_invalid" | "bad_signature") {
    super(message);
    this.name = "WalletProofError";
  }
}

export interface Challenge { nonce: string; issuedAt: Date; expiresAt: Date }

/** Storage for one-time nonces. `consume` must be atomic: of N concurrent uses of a nonce, exactly one wins. */
export interface NonceStore {
  issue(i: { userId: string; wallet: string; purpose: ProofPurpose }): Promise<Challenge>;
  /** Returns the challenge if the nonce is unknown-to-nobody: unused, unexpired and bound to this user, wallet and purpose. */
  consume(i: { userId: string; wallet: string; purpose: ProofPurpose; nonce: string }): Promise<Challenge | null>;
}

const PURPOSE_TEXT: Record<ProofPurpose, string> = {
  "register-organization": "register an organization and become its administrator",
  "claim-admin": "become an administrator of an organization",
  "link-wallet": "link this wallet to your samehere account",
  "sign-in": "sign in to samehere with this wallet",
};
/** What proof of wallet control needs from a chain: the address check and the signature check. */
export type ProofReader = Pick<ChainReader, "validateAddress" | "verifyMessageSignature">;

/** The exact text the wallet signs. The server rebuilds it from its own records: the client never supplies it. */
export function buildProofMessage(i: { domain: string; wallet: string; purpose: ProofPurpose } & Challenge): string {
  return [
    `${i.domain} wants you to prove you control this wallet.`,
    "",
    `This signature lets you ${PURPOSE_TEXT[i.purpose]}. It does not move any funds.`,
    "",
    `Domain: ${i.domain}`,
    `Wallet: ${i.wallet}`,
    `Nonce: ${i.nonce}`,
    `Purpose: ${i.purpose}`,
    `Issued at: ${i.issuedAt.toISOString()}`,
    `Expires at: ${i.expiresAt.toISOString()}`,
  ].join("\n");
}

export async function issueWalletChallenge(
  reader: Pick<ChainReader, "validateAddress">, store: NonceStore, i: { domain: string; userId: string; wallet: string; purpose: ProofPurpose },
): Promise<{ nonce: string; message: string; expiresAt: string }> {
  if (!reader.validateAddress(i.wallet)) throw new WalletProofError("Invalid wallet address", "invalid_input");
  const c = await store.issue({ userId: i.userId, wallet: i.wallet, purpose: i.purpose });
  return { nonce: c.nonce, expiresAt: c.expiresAt.toISOString(), message: buildProofMessage({ ...c, domain: i.domain, wallet: i.wallet, purpose: i.purpose }) };
}

/** Throws unless `signature` (base64) is a valid signature, by `wallet`, of the message tied to a fresh nonce. */
export async function verifyWalletOwnership(
  reader: ProofReader, store: NonceStore,
  i: { domain: string; userId: string; wallet: string; purpose: ProofPurpose; nonce: string; signature: string },
): Promise<void> {
  if (!reader.validateAddress(i.wallet) || !i.nonce || !i.signature) throw new WalletProofError("Invalid proof", "invalid_input");

  // Burn the nonce first: a failed attempt cannot be retried with the same nonce, and replays always lose.
  const c = await store.consume({ userId: i.userId, wallet: i.wallet, purpose: i.purpose, nonce: i.nonce });
  if (!c) throw new WalletProofError("This challenge is unknown, expired or already used. Request a new one.", "nonce_invalid");

  const message = new TextEncoder().encode(buildProofMessage({ ...c, domain: i.domain, wallet: i.wallet, purpose: i.purpose }));
  let sig: Uint8Array;
  try {
    sig = Uint8Array.from(Buffer.from(i.signature, "base64"));
  } catch {
    throw new WalletProofError("The signature is not valid base64", "bad_signature");
  }
  if (!(await reader.verifyMessageSignature(i.wallet, message, sig))) {
    throw new WalletProofError("The signature does not match this wallet", "bad_signature");
  }
}

/** In-memory store with an injectable clock: used by tests and local development. */
export class MemoryNonceStore implements NonceStore {
  private rows = new Map<string, Challenge & { userId: string; wallet: string; purpose: ProofPurpose; consumed: boolean }>();
  private seq = 0;
  constructor(private now: () => Date = () => new Date(), private ttlSeconds = PROOF_TTL_SECONDS) {}
  async issue(i: { userId: string; wallet: string; purpose: ProofPurpose }): Promise<Challenge> {
    const issuedAt = this.now();
    const c = { nonce: `nonce-${++this.seq}-${Math.random().toString(16).slice(2)}`, issuedAt, expiresAt: new Date(issuedAt.getTime() + this.ttlSeconds * 1000) };
    this.rows.set(c.nonce, { ...c, ...i, consumed: false });
    return c;
  }
  async consume(i: { userId: string; wallet: string; purpose: ProofPurpose; nonce: string }): Promise<Challenge | null> {
    const r = this.rows.get(i.nonce);
    if (!r || r.consumed || r.userId !== i.userId || r.wallet !== i.wallet || r.purpose !== i.purpose || r.expiresAt <= this.now()) return null;
    r.consumed = true;
    return { nonce: r.nonce, issuedAt: r.issuedAt, expiresAt: r.expiresAt };
  }
}

/** Postgres-backed store: calls the service-role functions of the migration. */
export function supabaseNonceStore(admin: { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }> }): NonceStore {
  type Row = { nonce?: string; issued_at: string; expires_at: string };
  const first = (data: unknown): Row | null => (Array.isArray(data) ? ((data[0] as Row) ?? null) : ((data as Row) ?? null));
  return {
    async issue({ userId, wallet, purpose }) {
      const { data, error } = await admin.rpc("issue_wallet_nonce", { _user: userId, _wallet: wallet, _purpose: purpose, _ttl_seconds: PROOF_TTL_SECONDS });
      const r = first(data);
      if (error || !r?.nonce) throw new Error(error?.message ?? "Could not issue a challenge");
      return { nonce: r.nonce, issuedAt: new Date(r.issued_at), expiresAt: new Date(r.expires_at) };
    },
    async consume({ userId, wallet, purpose, nonce }) {
      const { data, error } = await admin.rpc("consume_wallet_nonce", { _user: userId, _wallet: wallet, _nonce: nonce, _purpose: purpose });
      if (error) throw new Error(error.message);
      const r = first(data);
      return r ? { nonce, issuedAt: new Date(r.issued_at), expiresAt: new Date(r.expires_at) } : null;
    },
  };
}

/**
 * One-time challenges for signing in (migration 0019): there is no samehere session yet, so the nonce is tied to the wallet, not to a person.
 * `userId` in the NonceStore calls is ignored. The proof still binds the domain, the wallet and the purpose, and is burned on first use.
 */
export function loginNonceStore(admin: { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }> }): NonceStore {
  type Row = { nonce?: string; issued_at: string; expires_at: string };
  const first = (data: unknown): Row | null => (Array.isArray(data) ? ((data[0] as Row) ?? null) : ((data as Row) ?? null));
  return {
    async issue({ wallet, purpose }) {
      if (purpose !== "sign-in") throw new Error("login_nonce_purpose");
      const { data, error } = await admin.rpc("issue_login_nonce", { _wallet: wallet, _ttl_seconds: PROOF_TTL_SECONDS });
      const r = first(data);
      if (error || !r?.nonce) throw new Error(error?.message ?? "Could not issue a challenge");
      return { nonce: r.nonce, issuedAt: new Date(r.issued_at), expiresAt: new Date(r.expires_at) };
    },
    async consume({ wallet, purpose, nonce }) {
      if (purpose !== "sign-in") return null;
      const { data, error } = await admin.rpc("consume_login_nonce", { _wallet: wallet, _nonce: nonce });
      if (error) throw new Error(error.message);
      const r = first(data);
      return r ? { nonce, issuedAt: new Date(r.issued_at), expiresAt: new Date(r.expires_at) } : null;
    },
  };
}
