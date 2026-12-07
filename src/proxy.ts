// Refreshes the Supabase session cookie, keeps signed-out users out of /app and /orgs, sends signed-in users from the landing to /app,
// and serves the landing in the visitor's language (a static page per language, chosen by the cookie or the browser).
import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { LOCALE_COOKIE, resolveLocale } from "@/i18n";
import { getSupabaseEnv } from "@/lib/supabase/env";
import { decide, hasAuthCookie, movedTo } from "@/lib/routing";
import { isAdminPath, isMetricsUser, parseAllowedEmails } from "@/domain/metricsAccess";

export async function proxy(request: NextRequest) {
  const env = getSupabaseEnv();
  const locale = resolveLocale(request.cookies.get(LOCALE_COOKIE)?.value, request.headers.get("accept-language"));
  const path = request.nextUrl.pathname;
  // Old links (and emails already sent) keep working: /orgs/admin-invite moved to /app/admin-invite, query string included.
  const moved = movedTo(path);
  if (moved) {
    const url = request.nextUrl.clone();
    url.pathname = moved;
    return NextResponse.redirect(url);
  }
  const rewriteOnly = (to: string) => NextResponse.rewrite(new URL(to, request.url));

  // The private metrics: anyone who is not on the allow-list gets a real 404 (not a login redirect, not a 403), decided before anything streams.
  const adminPath = isAdminPath(path);

  // Visitors without a session cookie need no network round trip: the landing stays fast.
  if (!env || !hasAuthCookie(request.cookies.getAll().map((c) => c.name))) {
    if (adminPath) return rewriteOnly("/__not_found");
    const d = decide({ pathname: path, signedIn: false, locale });
    if (d.kind === "rewrite") return rewriteOnly(d.to);
    if (d.kind === "login") {
      const url = request.nextUrl.clone();
      url.pathname = "/login";
      url.search = `?next=${encodeURIComponent(d.next)}`;
      return NextResponse.redirect(url);
    }
    return NextResponse.next({ request });
  }

  let response = NextResponse.next({ request });
  const supabase = createServerClient(env.url, env.anonKey, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list) => {
        list.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        list.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });
  const { data: { user } } = await supabase.auth.getUser();

  if (adminPath && !isMetricsUser(user, parseAllowedEmails(process.env.METRICS_ALLOWED_EMAILS))) return rewriteOnly("/__not_found");

  const d = decide({ pathname: path, signedIn: !!user, locale });
  if (d.kind === "login") {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = `?next=${encodeURIComponent(d.next)}`;
    return NextResponse.redirect(url);
  }
  if (d.kind === "redirect") {
    const res = NextResponse.redirect(new URL(d.to, request.url));
    response.cookies.getAll().forEach((c) => res.cookies.set(c)); // keep a refreshed session
    return res;
  }
  if (d.kind === "rewrite") return rewriteOnly(d.to);
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|sw.js|offline.html|manifest.webmanifest|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
