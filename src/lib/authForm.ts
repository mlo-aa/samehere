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

/** Where the password-reset email sends the person: the callback turns the link into a session, then /reset asks for the new password. */
export const resetRedirect = (origin: string): string => `${origin}/auth/callback?next=${encodeURIComponent("/reset")}`;

export function validateNewPassword(password: string, again: string, t: T = id): string | null {
  if (password.length < MIN_PASSWORD) return t("The password needs at least {n} characters.", { n: MIN_PASSWORD });
  if (password !== again) return t("The two passwords are not the same.");
  return null;
}

export function friendlyAuthError(message: string, code?: string, t: T = id): string {
  const m = `${code ?? ""} ${message}`.toLowerCase();
  if (/invalid login|invalid_credentials/.test(m)) return t("Wrong email or password.");
  if (/already registered|user_already_exists/.test(m)) return t("That email already has an account. Sign in instead.");
  if (/rate limit|over_.*_rate_limit|too many/.test(m)) return t("Too many attempts. Wait a few minutes and try again.");
  if (/same_password|different from the old/.test(m)) return t("Choose a password you have not used before.");
  if (/weak_password|password should/.test(m)) return t("Choose a stronger password (at least {n} characters).", { n: MIN_PASSWORD });
  if (/email not confirmed|email_not_confirmed/.test(m)) return t("Confirm your email first: check your inbox for the link.");
  if (/session.{0,12}(missing|not found)|not authenticated|jwt|refresh_token/.test(m)) return t("The link expired or was opened in another browser. Request a new one.");
  return t("Something went wrong. Try again in a moment.");
}

/** Message for a failed "send me an email" request: the friendly auth message, or a gentle generic one. */
export function emailSendError(message: string, code: string | undefined, t: T = id): string {
  return friendlyAuthError(message, code) === "Something went wrong. Try again in a moment."
    ? t("We could not send the email right now. Try again in a few minutes.")
    : friendlyAuthError(message, code, t);
}

// ---- email code (one-time password) ----
export const OTP_LENGTH = 6;
export const RESEND_SECONDS = 60;
/** Supabase's default lifetime of an email code. Only used to tell "expired" from "wrong" after Supabase's single "expired or invalid" error. */
export const OTP_TTL_MS = 3_600_000;

/** Keeps only the digits (people paste "123 456" or "123-456") and at most 6. */
export const cleanCode = (raw: string): string => raw.replace(/\D/g, "").slice(0, OTP_LENGTH);

export function validateCode(code: string, t: T = id): string | null {
  return code.length === OTP_LENGTH ? null : t("Enter the 6-digit code.");
}

/** Message for a failed verifyOtp. Supabase answers "expired or invalid" for both, so the time since the code was sent decides which one to say. */
export function otpVerifyError(message: string, code: string | undefined, elapsedMs: number, t: T = id): string {
  const m = `${code ?? ""} ${message}`.toLowerCase();
  if (/rate limit|over_.*_rate_limit|too many/.test(m)) return t("Too many attempts. Wait a few minutes and try again.");
  if (/expired|invalid|otp_expired|not found/.test(m)) {
    return elapsedMs >= OTP_TTL_MS ? t("The code expired. Request a new one.") : t("That code is not right. Check it and try again, or request a new one.");
  }
  return t("Something went wrong. Try again in a moment.");
}

/** Message for a failed "email me a code" request (login: the account must already exist). */
export function otpSendError(message: string, code: string | undefined, t: T = id): string {
  const m = `${code ?? ""} ${message}`.toLowerCase();
  if (/signups? not allowed|otp_disabled|user not found|user_not_found/.test(m)) return t("We did not find an account with that email. Create one first.");
  return emailSendError(message, code, t);
}

/** Where to go after a session was made in the browser from an email code: the server claims invitations there, then continues to `next`. */
export const claimUrl = (origin: string, next: string): string => `${origin}/auth/claim?next=${encodeURIComponent(next)}`;

/** The dashboard as an absolute URL (a full page load, so the server sees the new session cookie). */
export const appUrl = (origin: string): string => `${origin}/app`;
