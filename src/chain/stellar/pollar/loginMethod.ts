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
 * Is this session allowed to continue? Yes when it uses the configured method, or the very method that linked the wallet (people who linked with
 * another method before this rule keep working). Otherwise returns the method they must use: the one that linked the wallet, else the configured one.
 */
export function loginMethodVerdict(current: LoginMethod | null, linked: LoginMethod | null, configured: LoginMethod = configuredLoginMethod()): { ok: true } | { ok: false; use: LoginMethod } {
  if (!current) return { ok: true };
  if (current === configured || current === linked) return { ok: true };
  return { ok: false, use: linked ?? configured };
}

export const WRONG_METHOD_CODE = "other_login_method";
