import { LOCALES, type Locale } from "@/i18n";

/** Pure routing rules of the proxy (kept apart so they can be tested). */
export type Decision =
  | { kind: "next" }
  | { kind: "login"; next: string }
  | { kind: "redirect"; to: string }
  | { kind: "rewrite"; to: string };

const isProtected = (p: string) => p === "/app" || p.startsWith("/app/") || p === "/orgs" || p.startsWith("/orgs/");

/** Old URLs that moved. The query string is kept by the proxy (invite links may carry one). */
const MOVED: Record<string, string> = { "/orgs/admin-invite": "/app/admin-invite" };
export const movedTo = (pathname: string): string | null => MOVED[pathname.replace(/\/+$/, "") || "/"] ?? null;

export function decide(i: { pathname: string; signedIn: boolean; locale: Locale }): Decision {
  const p = i.pathname;
  if (!i.signedIn && isProtected(p)) return { kind: "login", next: p };
  if (p === "/") return i.signedIn ? { kind: "redirect", to: "/app" } : { kind: "rewrite", to: `/l/${i.locale}` }; // the landing is static per language
  // /l/<locale> exists only for the languages we have. Anything else is a real 404 (a status, not a streamed "not found" page with 200):
  // rewriting to a path that does not exist makes Next answer 404 with the site's own not-found page.
  const m = /^\/l\/([^/]+)\/?$/.exec(p);
  if (m && !(LOCALES as readonly string[]).includes(m[1])) return { kind: "rewrite", to: "/__not_found" };
  return { kind: "next" };
}

/** Supabase keeps the session in `sb-<ref>-auth-token` (possibly split in chunks). Without it there is nobody to look up. */
export const hasAuthCookie = (names: readonly string[]) => names.some((n) => n.startsWith("sb-") && n.includes("auth-token"));

export const landingLocales = LOCALES;
