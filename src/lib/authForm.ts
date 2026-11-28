// Pure helpers for the login form (no network): validation and friendly messages for Supabase Auth errors.
export const MIN_PASSWORD = 8;

export function validateCredentials(email: string, password: string): string | null {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return "Enter a valid email address.";
  if (password.length < MIN_PASSWORD) return `The password needs at least ${MIN_PASSWORD} characters.`;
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

export function friendlyAuthError(message: string, code?: string): string {
  const m = `${code ?? ""} ${message}`.toLowerCase();
  if (/invalid login|invalid_credentials/.test(m)) return "Wrong email or password.";
  if (/already registered|user_already_exists/.test(m)) return "That email already has an account. Sign in instead.";
  if (/rate limit|over_.*_rate_limit|too many/.test(m)) return "Too many attempts. Wait a few minutes and try again.";
  if (/weak_password|password should/.test(m)) return `Choose a stronger password (at least ${MIN_PASSWORD} characters).`;
  if (/email not confirmed|email_not_confirmed/.test(m)) return "Confirm your email first: check your inbox for the link.";
  return "Something went wrong. Try again in a moment.";
}
