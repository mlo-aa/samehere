// Pollar as the SERVER sees it: "which Stellar wallet does this email have, and did Pollar verify the email?". The secret key never leaves the
// server (POLLAR_SECRET_KEY, no NEXT_PUBLIC_). Only a Test mode key (sec_testnet_...) is accepted: the app is testnet only.
import "server-only";

const BASE = "https://server.api.pollar.xyz/v3";

export type PollarLookup =
  | { status: "found"; email: string; wallet: string; verified: boolean; providers: string[] }
  | { status: "not_found" }
  | { status: "unavailable" };

export interface PollarDirectory { byEmail(email: string): Promise<PollarLookup> }

/** Pollar verifies an email only for the email code and for Google. A user that also has GitHub or a wallet attached does not count. */
export const VERIFIED_PROVIDERS = ["email", "google"] as const;
export const providersAreVerified = (providers: unknown): boolean =>
  Array.isArray(providers) && providers.length > 0 && providers.every((p) => typeof p === "string" && (VERIFIED_PROVIDERS as readonly string[]).includes(p.toLowerCase()));

interface RawUser { email?: unknown; providers?: unknown; wallets?: unknown }

/** Reads Pollar's `GET /v3/users?q=` answer. `q` may match more than the email, so only the exact (case-insensitive) email counts. */
export function parseLookup(body: unknown, email: string): PollarLookup {
  const items = ((body as { content?: { items?: unknown } } | null)?.content?.items ?? []) as RawUser[];
  const want = email.trim().toLowerCase();
  const user = Array.isArray(items) ? items.find((u) => typeof u.email === "string" && u.email.trim().toLowerCase() === want) : undefined;
  if (!user) return { status: "not_found" };
  const wallets = (Array.isArray(user.wallets) ? user.wallets : []) as { network?: unknown; public_key?: unknown }[];
  const stellar = wallets.filter((w) => typeof w.network === "string" && w.network.toUpperCase() === "STELLAR" && typeof w.public_key === "string");
  if (stellar.length !== 1) return { status: "not_found" }; // none, or ambiguous: never guess which wallet is theirs
  const providers = (Array.isArray(user.providers) ? user.providers : []).filter((p): p is string => typeof p === "string").map((p) => p.toLowerCase());
  return { status: "found", email: want, wallet: String(stellar[0].public_key), verified: providersAreVerified(providers), providers };
}

export function getPollarDirectory(env: Record<string, string | undefined> = process.env, fetcher: typeof fetch = fetch): PollarDirectory | null {
  const key = env.POLLAR_SECRET_KEY?.trim();
  if (!key) return null;
  if (!key.startsWith("sec_testnet_")) {
    console.error("pollar: POLLAR_SECRET_KEY is not a Test mode key (sec_testnet_...). This app is testnet only: refusing to use it.");
    return null;
  }
  return {
    async byEmail(email) {
      try {
        const res = await fetcher(`${BASE}/users?q=${encodeURIComponent(email.trim())}`, { headers: { "x-pollar-api-key": key, accept: "application/json" }, cache: "no-store", signal: AbortSignal.timeout(10_000) });
        if (!res.ok) { console.error("pollar: users lookup answered", res.status); return { status: "unavailable" }; }
        return parseLookup(await res.json().catch(() => null), email);
      } catch (e) {
        console.error("pollar: users lookup failed", e instanceof Error ? e.name : "error");
        return { status: "unavailable" };
      }
    },
  };
}
