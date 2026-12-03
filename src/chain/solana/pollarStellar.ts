// What the Stellar side of a Pollar session looks like, as plain data. No SDK import here (the SDK lives only in PollarBridge), so
// the rules can be tested and the screens can use the types without pulling the SDK chunk.

/**
 * - signed_out: no Pollar session.
 * - missing: signed in, but the session has no STELLAR wallet (for example an account that only has a Solana wallet).
 * - creating: the wallet is being created or its on-chain account is still being set up.
 * - ready: usable.
 * - timeout: it has been "creating" for longer than STELLAR_CREATE_TIMEOUT_MS: stop spinning and offer a retry.
 * - failed: Pollar could not set the account up (provisioning FAILED, or creating it threw).
 * - unavailable: this app does not provision Stellar wallets (disabled in the Pollar dashboard), or this kind of login cannot get one.
 */
export type StellarStatus = "signed_out" | "missing" | "creating" | "timeout" | "ready" | "failed" | "unavailable";

export interface StellarStatusInput {
  authenticated: boolean;
  /** The session's STELLAR wallet, if any. `provisioning` is Pollar's own field (READY | CREATING | FAILED | NONE). */
  wallet: { provisioning?: string } | null;
  /** `walletNotReadyReason(wallet, "STELLAR") !== null`: Pollar says the account cannot act on-chain yet. */
  notReady: boolean;
  creating: boolean;
  unavailable: boolean;
  createFailed: boolean;
  /** The "creating" state has lasted longer than STELLAR_CREATE_TIMEOUT_MS. */
  timedOut?: boolean;
}

export function stellarStatusOf(i: StellarStatusInput): StellarStatus {
  if (!i.authenticated) return "signed_out";
  if (i.wallet) {
    if (i.wallet.provisioning === "FAILED") return "failed";
    return i.notReady ? (i.timedOut ? "timeout" : "creating") : "ready";
  }
  if (i.creating) return i.timedOut ? "timeout" : "creating";
  if (i.unavailable) return "unavailable";
  if (i.createFailed) return "failed";
  return "missing";
}

/** A failure of `createWallet()`: the app (or this kind of login) cannot have a wallet created, versus a failure worth retrying. */
export function classifyCreateError(e: unknown): "unavailable" | "failed" {
  const code = typeof e === "object" && e !== null && "code" in e ? String((e as { code: unknown }).code) : "";
  return code.startsWith("SDK_WALLET_PROVISIONING_") ? "unavailable" : "failed";
}

/** How long "Creating your account…" may spin before we say it is taking too long and offer a retry. */
export const STELLAR_CREATE_TIMEOUT_MS = 45_000;
/** After createWallet() resolves, the wallet list can lag behind: look a few times before deciding the app has no Stellar. */
export const WALLET_POLL_ATTEMPTS = 4;
export const WALLET_POLL_DELAY_MS = 1_000;

/**
 * True as soon as `getWallets()` shows a STELLAR wallet; checks `attempts` times, `delayMs` apart, so the first look is immediate.
 * `signal` stops the waiting at once (the screen went away or a newer attempt started): the answer is then false and means nothing.
 */
export async function waitForStellarWallet(
  getWallets: () => { chain?: string }[],
  { attempts = WALLET_POLL_ATTEMPTS, delayMs = WALLET_POLL_DELAY_MS, signal, sleep = defaultSleep }: { attempts?: number; delayMs?: number; signal?: AbortSignal; sleep?: (ms: number, signal?: AbortSignal) => Promise<void> } = {},
): Promise<boolean> {
  for (let i = 0; i < attempts; i++) {
    if (signal?.aborted) return false;
    if (getWallets().some((w) => w.chain === "STELLAR")) return true;
    if (i < attempts - 1) await sleep(delayMs, signal);
  }
  return false;
}

/** A pause that ends early (and clears its timer) when the signal aborts. */
function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise<void>((resolve) => {
    if (signal?.aborted) return resolve();
    const done = () => { clearTimeout(id); signal?.removeEventListener("abort", done); resolve(); };
    const id = setTimeout(done, ms);
    signal?.addEventListener("abort", done);
  });
}
