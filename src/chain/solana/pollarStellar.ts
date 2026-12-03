// What the Stellar side of a Pollar session looks like, as plain data. No SDK import here (the SDK lives only in PollarBridge), so
// the rules can be tested and the screens can use the types without pulling the SDK chunk.

/**
 * - signed_out: no Pollar session.
 * - missing: signed in, but the session has no STELLAR wallet (for example an account that only has a Solana wallet).
 * - creating: the wallet is being created or its on-chain account is still being set up.
 * - ready: usable.
 * - failed: Pollar could not set the account up (provisioning FAILED, or creating it threw).
 * - unavailable: this app does not provision Stellar wallets (disabled in the Pollar dashboard), or this kind of login cannot get one.
 */
export type StellarStatus = "signed_out" | "missing" | "creating" | "ready" | "failed" | "unavailable";

export interface StellarStatusInput {
  authenticated: boolean;
  /** The session's STELLAR wallet, if any. `provisioning` is Pollar's own field (READY | CREATING | FAILED | NONE). */
  wallet: { provisioning?: string } | null;
  /** `walletNotReadyReason(wallet, "STELLAR") !== null`: Pollar says the account cannot act on-chain yet. */
  notReady: boolean;
  creating: boolean;
  unavailable: boolean;
  createFailed: boolean;
}

export function stellarStatusOf(i: StellarStatusInput): StellarStatus {
  if (!i.authenticated) return "signed_out";
  if (i.wallet) {
    if (i.wallet.provisioning === "FAILED") return "failed";
    return i.notReady ? "creating" : "ready";
  }
  if (i.creating) return "creating";
  if (i.unavailable) return "unavailable";
  if (i.createFailed) return "failed";
  return "missing";
}

/** A failure of `createWallet()`: the app (or this kind of login) cannot have a wallet created, versus a failure worth retrying. */
export function classifyCreateError(e: unknown): "unavailable" | "failed" {
  const code = typeof e === "object" && e !== null && "code" in e ? String((e as { code: unknown }).code) : "";
  return code.startsWith("SDK_WALLET_PROVISIONING_") ? "unavailable" : "failed";
}
