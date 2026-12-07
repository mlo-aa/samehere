// What "preparing your wallet" means, as plain rules (no SDK here, so they are easy to test).
//
//  connect  → Cavos opens the wallet with the Supabase identity (no second login)
//  create   → the account does not exist on Stellar yet: create it
//  fund     → it has no test XLM for network fees: ask the testnet faucet
//  trustline→ open the Circle testnet USDC trustline (sponsored), so this wallet can be paid in USDC
//  link     → sign a one-time message and let the server save the G address
export type PrepStep = "connect" | "create" | "fund" | "trustline" | "link";
export type WalletPhase = "off" | "signed_out" | "preparing" | "needs_code" | "ready" | "failed";

// ---- Recovery by email code (Cavos enclave) -------------------------------------------------------------------------------------------------------
// The code is asked only when it is needed: to create the wallet, and to open it on a device that has no key. Not at every sign-in.
//   create → first wallet of this account · device → the account already has a wallet, this device does not hold its key
//   enroll → a wallet made before recovery existed (this device holds the key): seal a recovery copy once
export type CodeMode = "create" | "device" | "enroll";
export type CodeStage = "sending" | "sent" | "verifying";
export interface CodeState {
  mode: CodeMode;
  /** The samehere account's own email: the code goes there and it is not editable. */
  email: string;
  stage: CodeStage;
  /** Plain-language reason (an English key for `t`), or null. */
  error: string | null;
  /** The real Cavos error behind `error` (debug builds only), or null. */
  detail: string | null;
  /** Epoch ms when "Resend code" is allowed again. */
  resendAt: number;
  resend: () => void;
  verify: (code: string) => void;
  /** Only `enroll` can be put off; the other two block the wallet. */
  cancel: (() => void) | null;
}
export const RESEND_COOLDOWN_MS = 30_000;
export const CODE_LENGTH = 9;

/** The kit refuses to create or restore a wallet while recovery is on and it has no recovery credential yet. */
export const isRecoveryRequired = (message: string): boolean => /protected by recovery|sign in again with google, apple or an email code|complete a fresh social login/i.test(message);

export type CodeErrorKind = "invalid" | "expired" | "rate_limited" | "network" | "unknown";
export function codeErrorKind(e: unknown): CodeErrorKind {
  const msg = e instanceof Error ? e.message : typeof e === "string" ? e : "";
  if (/too many|rate.?limit|429|locked|try again later|attempts/i.test(msg)) return "rate_limited";
  if (/expired|too old|older than|no longer valid|not started|login.?not.?started|superseded|latest code/i.test(msg)) return "expired";
  if (/invalid|incorrect|wrong|does not match|mismatch|not match|bad code|rejected|denied|unauthori[sz]ed|400|401|403/i.test(msg)) return "invalid";
  if (/network|failed to fetch|fetch|timeout|timed out|unreachable|50\d/i.test(msg)) return "network";
  return "unknown";
}
export const CODE_ERROR_TEXT: Record<CodeErrorKind, string> = {
  invalid: "That code is not right. Check it and try again.",
  expired: "That code expired. Ask for a new one.",
  rate_limited: "Too many tries. Wait a few minutes and ask for a new code.",
  network: "We could not reach the network. Check your connection and try again.",
  unknown: "We could not check that code. Try again.",
};
export const CODE_SEND_FAILED = "We could not send the code. Try again in a moment.";
export const CODE_NOT_ACCEPTED = "The wallet did not accept the code. Ask for a new one and try again.";

/** What a person types: letters and digits only, upper case (people paste "ab3-d4e..." or add spaces). */
export const cleanCode = (raw: string): string => raw.replace(/[^a-z0-9]/gi, "").toUpperCase().slice(0, CODE_LENGTH);

/** Under this many stroops (1 XLM = 10,000,000) the wallet asks the faucet for test XLM. */
export const MIN_BALANCE_STROOPS = 50_000_000n;

export const STEP_TEXT: Record<PrepStep, string> = {
  connect: "Preparing your wallet…",
  create: "Creating your wallet…",
  fund: "Adding test funds for network fees…",
  trustline: "Enabling USDC on your wallet…",
  link: "Linking your wallet to your account…",
};

/** One short sentence for the person. Anything technical becomes a generic one: the raw error goes to the console, not to the screen. */
export function walletErrorText(e: unknown): string {
  const msg = e instanceof Error ? e.message : typeof e === "string" ? e : "";
  if (/cancel|denied|declin|NotAllowed|abort/i.test(msg)) return "You cancelled the approval. Try again when you are ready.";
  if (/not authorized yet/i.test(msg)) return "This device is not authorized for your wallet yet. Sign in on the device where you created it, or ask for the emailed code to open it here.";
  if (/faucet/i.test(msg)) return "The test faucet did not answer. Try again in a moment.";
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
