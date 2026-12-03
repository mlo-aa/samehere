// Pollar (embedded wallets) as seen from the SERVER. Its secret key never leaves the server (POLLAR_SECRET_KEY, no NEXT_PUBLIC_).
// One question only: "which Solana wallet does Pollar hold for this VERIFIED email?". The answer is data from a third party:
// it is parsed strictly and a wallet is accepted only if it is a valid Solana address for a user whose email Pollar itself verified.
import "server-only";
import { z } from "zod";

export type WalletLookup =
  | { status: "found"; wallet: string; userId: string }
  | { status: "not_found" }
  | { status: "unavailable"; reason: string };

export interface PollarDirectory {
  /** The Solana wallet of the Pollar user that signed in with this email through Google or an email code. */
  solanaWalletForEmail(email: string): Promise<WalletLookup>;
  /** Same for the Stellar (G) wallet. TESTNET only. */
  stellarWalletForEmail(email: string): Promise<WalletLookup>;
  /** By the organization's chain. */
  walletForEmail(chain: "solana" | "stellar", email: string): Promise<WalletLookup>;
}

const BASE_URL = "https://server.api.pollar.xyz/v3";
/** Sign-in methods where Pollar itself confirms control of the mailbox. GitHub, wallets and passkeys do not prove an email. */
const EMAIL_VERIFIED_PROVIDERS = new Set(["google", "email"]);

const User = z.object({
  id: z.string(),
  email: z.string().nullable().optional(),
  providers: z.array(z.string()).default([]),
  // Not documented in the OpenAPI today: if Pollar starts sending an explicit flag, it decides.
  email_verified: z.boolean().optional(),
  emailVerified: z.boolean().optional(),
  wallets: z.array(z.object({ network: z.string(), public_key: z.string() })).default([]),
});
const Envelope = z.object({ success: z.literal(true), content: z.object({ items: z.array(User) }) });

/**
 * Pure lookup logic (tested without the network). `validateAddress` is the chain port's own check.
 * Fails closed: anything unexpected is "unavailable" or "not_found", never a guessed wallet.
 */
/**
 * Did Pollar itself verify this user's email? An explicit flag wins when the response carries one. Without it we accept only users whose
 * providers are ALL ones that confirm a mailbox (Google, email code): a user who also has GitHub or a wallet attached could hold an
 * email that one of those never verified, and the response does not say which provider the email came from.
 */
function emailIsVerified(u: z.infer<typeof User>): boolean {
  const flag = u.email_verified ?? u.emailVerified;
  if (flag !== undefined) return flag;
  return u.providers.length > 0 && u.providers.every((p) => EMAIL_VERIFIED_PROVIDERS.has(p.toLowerCase()));
}

export function pickSolanaWallet(payload: unknown, email: string, validateAddress: (a: string) => boolean): WalletLookup {
  return pickWallet(payload, email, (w) => /sol/i.test(w.network) && !/main/i.test(w.network) && validateAddress(w.public_key), "Solana");
}

/** Stellar: a G account on a testnet network. Mainnet ("public"/"mainnet") wallets never count. */
export function pickStellarWallet(payload: unknown, email: string, validateAddress: (a: string) => boolean): WalletLookup {
  return pickWallet(payload, email, (w) => /stell/i.test(w.network) && !/main|public/i.test(w.network) && w.public_key.startsWith("G") && validateAddress(w.public_key), "Stellar");
}

function pickWallet(payload: unknown, email: string, accept: (w: { network: string; public_key: string }) => boolean, label: string): WalletLookup {
  const parsed = Envelope.safeParse(payload);
  if (!parsed.success) return { status: "unavailable", reason: "Unexpected answer from the wallet service" };
  const wanted = email.trim().toLowerCase();
  const users = parsed.data.content.items.filter((u) => u.email?.trim().toLowerCase() === wanted && emailIsVerified(u));
  if (users.length === 0) return { status: "not_found" };
  const found = new Map<string, string>(); // wallet -> userId
  for (const u of users) {
    for (const w of u.wallets) {
      // Testnet/devnet only (CLAUDE.md rule 4): the `accept` rule ignores anything that says mainnet.
      if (accept(w)) found.set(w.public_key, u.id);
    }
  }
  if (found.size === 0) return { status: "not_found" };
  if (found.size > 1) return { status: "unavailable", reason: `More than one ${label} wallet matches this email` };
  const [[wallet, userId]] = [...found];
  return { status: "found", wallet, userId };
}

export function getPollarDirectory(
  validateAddress: (a: string) => boolean,
  env: Record<string, string | undefined> = process.env,
  fetchFn: typeof fetch = fetch,
): PollarDirectory | null {
  const key = env.POLLAR_SECRET_KEY?.trim();
  if (!key) return null;
  if (!key.startsWith("sec_testnet_")) {
    console.error("pollar: POLLAR_SECRET_KEY is not a Test mode key (sec_testnet_...). This app is devnet only: refusing to use it.");
    return null;
  }
  const lookup = async (email: string, pick: typeof pickSolanaWallet): Promise<WalletLookup> => {
    try {
      const res = await fetchFn(`${BASE_URL}/users?q=${encodeURIComponent(email.trim().toLowerCase())}`, {
        headers: { "x-pollar-api-key": key }, cache: "no-store", signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) return { status: "unavailable", reason: `The wallet service answered ${res.status}` };
      return pick(await res.json(), email, validateAddress);
    } catch {
      return { status: "unavailable", reason: "The wallet service could not be reached" };
    }
  };
  const dir: PollarDirectory = {
    solanaWalletForEmail: (email) => lookup(email, pickSolanaWallet),
    stellarWalletForEmail: (email) => lookup(email, pickStellarWallet),
    walletForEmail: (chain, email) => (chain === "stellar" ? dir.stellarWalletForEmail(email) : dir.solanaWalletForEmail(email)),
  };
  return dir;
}
