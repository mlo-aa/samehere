// Which relying party (RP ID and origin) a request may use. WebAuthn binds a credential to its RP ID, so this decides where passkeys work:
// production, this project's Vercel previews, localhost for development, and anything listed in PASSKEY_ALLOWED_HOSTS.
import { BRAND } from "@/config/brand";
import type { Rp } from "./passkeys";

export const PRODUCTION_HOST = "samehereapp.vercel.app";
/** samehere-<hash>-mlo-aas-projects.vercel.app and samehere-git-<branch>-mlo-aas-projects.vercel.app */
export const PREVIEW_HOST = /^samehere(?:-[a-z0-9]+)+-mlo-aas-projects\.vercel\.app$/;

export function resolveRp(hostHeader: string | null, env: Record<string, string | undefined> = process.env): Rp | null {
  const host = (hostHeader ?? "").trim().toLowerCase();
  if (!host || host.length > 253) return null;
  const hostname = host.replace(/:\d+$/, "");
  const extra = (env.PASSKEY_ALLOWED_HOSTS ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  const local = hostname === "localhost";
  if (!(hostname === PRODUCTION_HOST || PREVIEW_HOST.test(hostname) || local || extra.includes(hostname))) return null;
  // PASSKEY_RP_ID can widen the RP ID to a parent domain (so subdomains share passkeys); it must be a real suffix of the host.
  const forced = env.PASSKEY_RP_ID?.trim().toLowerCase();
  const id = forced && (hostname === forced || hostname.endsWith(`.${forced}`)) ? forced : hostname;
  return { id, origin: `${local ? "http" : "https"}://${host}`, name: BRAND.name };
}
