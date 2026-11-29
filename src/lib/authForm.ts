// Pure helpers for the login form (no network): validation and friendly messages for Supabase Auth errors.
import type { T } from "@/i18n";

export const MIN_PASSWORD = 8;
const id: T = (k, v) => (v ? k.replace(/\{(\w+)\}/g, (m, n: string) => String(v[n] ?? m)) : k);

export function validateCredentials(email: string, password: string, t: T = id): string | null {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return t("Enter a valid email address.");
  if (password.length < MIN_PASSWORD) return t("The password needs at least {n} characters.", { n: MIN_PASSWORD });
  return null;
}

/**
 * Post-login redirect target: a path on THIS origin or "/". Rejects backslashes (browsers treat "\\" like "/", so "/\\evil.com"
 * can become "//evil.com"), control characters, and anything that resolves to a different origin.
 */
export function safeNext(raw: string | null, origin = "http://localhost"): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || /[\\\u0000-\u001f\u007f]/.test(raw)) return "/";
  try {
    const u = new URL(raw, origin);
    if (u.origin !== new URL(origin).origin) return "/";
    return `${u.pathname}${u.search}${u.hash}`;
  } catch { return "/"; }
}

export const AUTH_LINK_ERROR = "The link expired or was opened in another browser. Request a new one.";
export const authLinkError = (t: T = id) => t("The link expired or was opened in another browser. Request a new one.");

export function friendlyAuthError(message: string, code?: string, t: T = id): string {
  const m = `${code ?? ""} ${message}`.toLowerCase();
  if (/invalid login|invalid_credentials/.test(m)) return t("Wrong email or password.");
  if (/already registered|user_already_exists/.test(m)) return t("That email already has an account. Sign in instead.");
  if (/rate limit|over_.*_rate_limit|too many/.test(m)) return t("Too many attempts. Wait a few minutes and try again.");
  if (/weak_password|password should/.test(m)) return t("Choose a stronger password (at least {n} characters).", { n: MIN_PASSWORD });
  if (/email not confirmed|email_not_confirmed/.test(m)) return t("Confirm your email first: check your inbox for the link.");
  return t("Something went wrong. Try again in a moment.");
}

/** Message for a failed "send me an email" request: the friendly auth message, or a gentle generic one. */
export function emailSendError(message: string, code: string | undefined, t: T = id): string {
  return friendlyAuthError(message, code) === "Something went wrong. Try again in a moment."
    ? t("We could not send the email right now. Try again in a few minutes.")
    : friendlyAuthError(message, code, t);
}
