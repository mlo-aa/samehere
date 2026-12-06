// What "preparing your wallet" means, as plain rules (no SDK here, so they are easy to test).
//
//  connect  → Cavos opens the wallet with the Supabase identity (no second login)
//  create   → the account does not exist on Stellar yet: create it
//  fund     → it has no test XLM for network fees: ask the testnet faucet
//  link     → sign a one-time message and let the server save the G address
export type PrepStep = "connect" | "create" | "fund" | "link";
export type WalletPhase = "off" | "signed_out" | "preparing" | "ready" | "failed";

/** Under this many stroops (1 XLM = 10,000,000) the wallet asks the faucet for test XLM. */
export const MIN_BALANCE_STROOPS = 50_000_000n;

export const STEP_TEXT: Record<PrepStep, string> = {
  connect: "Preparing your wallet…",
  create: "Creating your wallet…",
  fund: "Adding test funds for network fees…",
  link: "Linking your wallet to your account…",
};

/** One short sentence for the person. Anything technical becomes a generic one: the raw error goes to the console, not to the screen. */
export function walletErrorText(e: unknown): string {
  const msg = e instanceof Error ? e.message : typeof e === "string" ? e : "";
  if (/cancel|denied|declin|NotAllowed|abort/i.test(msg)) return "You cancelled the approval. Try again when you are ready.";
  if (/faucet/i.test(msg)) return "The test faucet did not answer. Try again in a moment.";
  if (/network|fetch|timeout|timed out|unavailable|Horizon|502|503/i.test(msg)) return "We could not reach the network. Check your connection and try again.";
  return "We could not prepare your wallet. Try again.";
}

export function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  bytes.forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin);
}
