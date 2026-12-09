// Which Pollar sign-in method this app expects, and what to say when a person comes back with another one. No SDK import: safe from any screen.
//
// Pollar gives the same person a different wallet per method (Google vs email code). The app keeps ONE method (env, default the email code) and
// remembers the one that linked each wallet, so a mismatch gets a clear message instead of a generic error.
export type LoginMethod = "email" | "google" | "github" | "oidc";
const METHODS: readonly LoginMethod[] = ["email", "google", "github", "oidc"];

export const isLoginMethod = (v: unknown): v is LoginMethod => typeof v === "string" && (METHODS as readonly string[]).includes(v);

/** The method configured for this deployment (NEXT_PUBLIC_POLLAR_LOGIN_METHOD). Anything unknown falls back to the email code. */
export function configuredLoginMethod(raw: string | undefined = process.env.NEXT_PUBLIC_POLLAR_LOGIN_METHOD): LoginMethod {
  const v = raw?.trim().toLowerCase();
  return isLoginMethod(v) ? v : "email";
}

/** The message for a person who came back with another method. Whole sentences (not built from parts) so each one has its own translation. */
export const WRONG_METHOD_TEXT: Record<LoginMethod | "unknown", string> = {
  email: "You signed in with another method. Sign in with the email code, as the first time.",
  google: "You signed in with another method. Sign in with Google, as the first time.",
  github: "You signed in with another method. Sign in with GitHub, as the first time.",
  oidc: "You signed in with another method. Sign in with your company account, as the first time.",
  unknown: "You signed in with another method. Sign in with the same method as the first time.",
};

/** The method of the current Pollar session, from its wallet. Null when Pollar does not say (then nothing is enforced). */
export function sessionMethod(provider: unknown): LoginMethod | null {
  return isLoginMethod(provider) ? provider : null;
}

/**
 * Is this session allowed to continue? The method only matters when the wallet cannot settle it:
 *  - no wallet linked yet: the configured method applies (the default is only for people without a wallet);
 *  - the session's wallet IS the linked wallet: always fine, whatever the method. `backfill` says the row has no method yet, so the caller records
 *    the current one (old rows have `login_method` null);
 *  - a wallet is linked but the method was never recorded (null): any method is accepted here and only the wallet is compared; if it differs the
 *    server decides whether the link may be replaced (never for a wallet that is a member of a shared account), and says so;
 *  - a wallet and its method are known: the configured method or that method pass, anything else is asked to use the method that linked the wallet.
 */
export function loginMethodVerdict(i: { current: LoginMethod | null; linkedWallet: string | null; linkedMethod: LoginMethod | null; address: string; configured?: LoginMethod }): { ok: true; backfill: boolean } | { ok: false; use: LoginMethod } {
  const configured = i.configured ?? configuredLoginMethod();
  if (!i.current) return { ok: true, backfill: false };
  if (!i.linkedWallet) return i.current === configured ? { ok: true, backfill: false } : { ok: false, use: configured };
  if (i.linkedWallet === i.address) return { ok: true, backfill: i.linkedMethod === null };
  if (i.linkedMethod === null) return { ok: true, backfill: false };
  if (i.current === configured || i.current === i.linkedMethod) return { ok: true, backfill: false };
  return { ok: false, use: i.linkedMethod };
}

export const WRONG_METHOD_CODE = "other_login_method";
