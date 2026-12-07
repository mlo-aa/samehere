// What "preparing your wallet" means, as plain rules (no SDK here, so they are easy to test).
//  connect → find out whether this person already has a wallet, and which passkey opens it
//  create  → no wallet yet: make a passkey (Face ID / fingerprint) and deploy the wallet (fees paid by samehere)
//  open    → use the passkey to open the wallet on this device
//  link    → prove to the server that this person holds the passkey (one signature over a one-time challenge)
export type PrepStep = "connect" | "create" | "open" | "link";
export type WalletPhase = "off" | "signed_out" | "preparing" | "needs_passkey" | "ready" | "failed";

export const STEP_TEXT: Record<PrepStep, string> = {
  connect: "Preparing your wallet…",
  create: "Creating your wallet…",
  open: "Opening your wallet…",
  link: "Linking your wallet to your account…",
};

/** One short sentence for the person. Anything technical becomes a generic one: the raw error goes to the console and the preview panel. */
export function walletErrorText(e: unknown): string {
  const msg = e instanceof Error ? e.message : typeof e === "string" ? e : "";
  if (/cancel|denied|declin|NotAllowed|abort|timed out or was not allowed/i.test(msg)) return "You cancelled the approval. Try again when you are ready.";
  if (/rp_not_allowed|cannot use passkeys/i.test(msg)) return "Passkeys do not work on this address.";
  if (/wallet_exists|already has a wallet/i.test(msg)) return "Your account already has a wallet. Reload the page to open it.";
  if (/not_configured|not available right now/i.test(msg)) return "Wallets are not available right now. Try again later.";
  if (/network|fetch|timeout|timed out|unavailable|502|503/i.test(msg)) return "We could not reach the network. Check your connection and try again.";
  return "We could not prepare your wallet. Try again.";
}

/** A Soroban payment failing with token error #13 means the payee has no trustline for the asset. */
export function paymentErrorText(message: string): string | null {
  if (/Error\(Contract,\s*#13\)/.test(message)) return "The recipient wallet cannot receive USDC yet: it has no USDC trustline. Ask them to open the app once (it enables USDC automatically) and try again.";
  return null;
}
