// The base URL emails must send people back to. It comes from the CURRENT deployment, never from a hardcoded host: Supabase only honours an
// `emailRedirectTo` that is in its Redirect URLs, and otherwise falls back to the Site URL (production), which is how an invite sent from a
// preview used to land on production.
type Env = Record<string, string | undefined>;

const https = (host: string) => `https://${host.replace(/^https?:\/\//, "").replace(/\/+$/, "")}`;

/**
 * - Vercel preview: https://${VERCEL_BRANCH_URL} (the stable per-branch URL, the one allowed in Supabase as `https://<branch-url>/**`;
 *   the per-deployment VERCEL_URL changes with every push and would never be in that list). VERCEL_URL only if the branch URL is missing.
 * - Vercel production: https://${VERCEL_PROJECT_PRODUCTION_URL} (the project's production domain).
 * - Anywhere else (local): the origin of the request, or http://localhost:3000.
 */
export function appBaseUrl(env: Env = process.env, requestOrigin?: string): string {
  if (env.VERCEL_ENV === "production") {
    const host = env.VERCEL_PROJECT_PRODUCTION_URL || env.NEXT_PUBLIC_APP_URL;
    if (host) return https(host);
  }
  if (env.VERCEL_ENV === "preview") {
    const host = env.VERCEL_BRANCH_URL || env.VERCEL_URL;
    if (host) return https(host);
  }
  return requestOrigin ?? "http://localhost:3000";
}

/**
 * Where an invitation LINK (shown to an admin to copy and share, not emailed through Supabase) must point: the host the admin is using right now.
 * A preview's per-branch alias asks for a Vercel login, so on previews and locally the request's own origin wins. In production: the production
 * domain (NEXT_PUBLIC_APP_URL first, as configured), falling back to the request's origin.
 */
export function inviteLinkBase(env: Env = process.env, requestOrigin?: string): string {
  if (env.VERCEL_ENV === "production") {
    const host = env.NEXT_PUBLIC_APP_URL || env.VERCEL_PROJECT_PRODUCTION_URL;
    if (host) return https(host);
  }
  return requestOrigin ?? "http://localhost:3000";
}

/** In the browser: the value next.config.ts computed for this deployment, or this tab's own origin (local dev). */
export const clientBaseUrl = (): string => process.env.NEXT_PUBLIC_APP_BASE_URL || window.location.origin;
