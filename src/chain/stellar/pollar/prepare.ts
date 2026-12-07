// What "preparing your wallet" means, as plain rules (no SDK here, so they are easy to test).
//
//  connect  → the person signs in to the wallet service (Pollar) with their samehere email, and it opens their Stellar wallet
//  create   → the person has no Stellar wallet yet: Pollar creates it
//  fund     → it has no test XLM for network fees: ask the testnet funder
//  trustline→ open the Circle testnet USDC trustline, so this wallet can be paid in USDC
//  link     → sign a one-time message and let the server save the G address
export type PrepStep = "connect" | "create" | "fund" | "trustline" | "link";
/** needs_login: the wallet service has no session for this person yet (first time, or a session that was not theirs was closed). */
export type WalletPhase = "off" | "signed_out" | "needs_login" | "preparing" | "ready" | "failed";

/** Under this many stroops (1 XLM = 10,000,000) the wallet asks the faucet for test XLM. */
export const MIN_BALANCE_STROOPS = 50_000_000n;

export const STEP_TEXT: Record<PrepStep, string> = {
  connect: "Preparing your wallet…",
  create: "Creating your wallet…",
  fund: "Adding test funds for network fees…",
  trustline: "Enabling USDC on your wallet…",
  link: "Linking your wallet to your account…",
};

export const WALLET_IS_MEMBER_TEXT = "Your account's wallet is already part of a shared account. Open your wallet with the original account you used first.";
export const WALLET_MISMATCH_TEXT = "Your account is linked to a different wallet. Reload the page and try again.";

/** One short sentence for the person. Anything technical becomes a generic one: the raw error goes to the console, not to the screen. */
export function walletErrorText(e: unknown): string {
  const msg = e instanceof Error ? e.message : typeof e === "string" ? e : "";
  const code = typeof e === "object" && e !== null && "code" in e ? String((e as { code: unknown }).code) : "";
  if (code === "wallet_is_member") return WALLET_IS_MEMBER_TEXT;
  if (code === "wallet_mismatch" || /wallet_mismatch/.test(msg)) return WALLET_MISMATCH_TEXT;
  if (/cancel|denied|declin|NotAllowed|abort/i.test(msg)) return "You cancelled the approval. Try again when you are ready.";
  if (/faucet|funder/i.test(msg)) return "The test faucet did not answer. Try again in a moment.";
  if (/network|fetch|timeout|timed out|unavailable|Horizon|502|503/i.test(msg)) return "We could not reach the network. Check your connection and try again.";
  return "We could not prepare your wallet. Try again.";
}

export function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  bytes.forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin);
}

export const USDC_TRUSTLINE = { code: "USDC", issuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5" } as const;
const HORIZON_TESTNET = "https://horizon-testnet.stellar.org";

/** True when the account already trusts Circle's testnet USDC (so nothing needs signing). Throws when Horizon cannot answer. */
export async function hasUsdcTrustline(address: string, fetcher: typeof fetch = fetch): Promise<boolean> {
  const res = await fetcher(`${HORIZON_TESTNET}/accounts/${address}`, { cache: "no-store" });
  if (res.status === 404) return false;
  if (!res.ok) throw new Error(`Horizon answered ${res.status}`);
  const body = (await res.json()) as { balances?: { asset_code?: string; asset_issuer?: string }[] };
  return !!body.balances?.some((b) => b.asset_code === USDC_TRUSTLINE.code && b.asset_issuer === USDC_TRUSTLINE.issuer);
}

/** A Soroban payment failing with token error #13 means the payee has no trustline for the asset. */
export function paymentErrorText(message: string): string | null {
  if (/Error\(Contract,\s*#13\)/.test(message)) return "The recipient wallet cannot receive USDC yet: it has no USDC trustline. Ask them to open the app once (it enables USDC automatically) and try again.";
  return null;
}

/** The account's XLM in stroops (0 when it does not exist yet). Throws when Horizon cannot answer. */
export async function nativeBalanceStroops(address: string, fetcher: typeof fetch = fetch): Promise<bigint> {
  const res = await fetcher(`${HORIZON_TESTNET}/accounts/${address}`, { cache: "no-store" });
  if (res.status === 404) return 0n;
  if (!res.ok) throw new Error(`Horizon answered ${res.status}`);
  const body = (await res.json()) as { balances?: { asset_type?: string; balance?: string }[] };
  const native = body.balances?.find((b) => b.asset_type === "native")?.balance ?? "0";
  const [whole, frac = ""] = native.split(".");
  return BigInt(whole || "0") * 10_000_000n + BigInt(frac.padEnd(7, "0").slice(0, 7) || "0");
}
