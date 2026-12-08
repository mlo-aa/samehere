// Signing in with the wallet: the person opened Pollar's email code, the wallet signed a one-time challenge, and the server asks Pollar whether
// that email really belongs to that wallet. The email the browser claims is never trusted on its own.
import type { PollarDirectory } from "./pollarDirectory";

export class PollarSignInError extends Error {
  constructor(message: string, readonly status: number, readonly code: "not_configured" | "unavailable" | "not_found" | "email_unverified" | "wallet_mismatch" | "invalid_email") {
    super(message);
    this.name = "PollarSignInError";
  }
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Returns the normalized email when Pollar says: this email, verified by the email code or Google, owns exactly this wallet. Throws otherwise. */
export async function confirmPollarIdentity(directory: PollarDirectory | null, email: string, wallet: string): Promise<string> {
  const mail = email.trim().toLowerCase();
  if (!EMAIL.test(mail) || mail.length > 254) throw new PollarSignInError("Enter a valid email address.", 422, "invalid_email");
  if (!directory) throw new PollarSignInError("Signing in with the wallet is not set up on this server yet.", 503, "not_configured");
  const found = await directory.byEmail(mail);
  if (found.status === "unavailable") throw new PollarSignInError("We could not reach the wallet service. Try again in a moment.", 503, "unavailable");
  if (found.status === "not_found") throw new PollarSignInError("We could not find that wallet. Open it again and retry.", 404, "not_found");
  if (!found.verified) throw new PollarSignInError("Sign in with the email code (or Google): that email was not verified by the wallet service.", 403, "email_unverified");
  if (found.wallet !== wallet) throw new PollarSignInError("That email belongs to a different wallet. Sign in with the same method as the first time.", 409, "wallet_mismatch");
  return found.email;
}
