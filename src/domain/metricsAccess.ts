// Who may see the private metrics. Pure: the proxy, the pages and the export route all use these two functions.

/** METRICS_ALLOWED_EMAILS: comma separated, server-side only (never a NEXT_PUBLIC_ variable). Empty or missing = nobody. */
export function parseAllowedEmails(raw: string | undefined | null): Set<string> {
  return new Set((raw ?? "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean));
}

/** A signed-in person with a confirmed email that is on the list. */
export function isMetricsUser(user: { email?: string | null; email_confirmed_at?: string | null } | null | undefined, allowed: ReadonlySet<string>): boolean {
  if (!user?.email || !user.email_confirmed_at) return false;
  return allowed.has(user.email.trim().toLowerCase());
}

export const isAdminPath = (pathname: string): boolean => pathname === "/admin" || pathname.startsWith("/admin/");
