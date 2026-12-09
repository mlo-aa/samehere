// App-generated invitations, server side (service role). Never import from client code.
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { parseInviteInput, sha256 } from "@/domain/appInvite";

export interface AppInvite { kind: "member" | "admin"; id: string; orgId: string; orgName: string; role: "solicitante" | "lector" | "admin"; email: string | null; expiresAt: string; code: string }

/** The invitation behind a pasted token or a typed code, only while it is unused and not expired. Anything else (unknown, used, expired, wrong secret) is null. */
export async function findAppInvite(admin: SupabaseClient, raw: string, now: number = Date.now()): Promise<AppInvite | null> {
  const parsed = parseInviteInput(raw);
  if (!parsed) return null;
  const hash = sha256(parsed.code);
  // Member invitations first, then admin ones (the signer flow). Codes are random, so the same one never lives in both.
  const { data: m } = await admin.from("invites").select("id, org_id, role, email, token_hash, expires_at, used_at").eq("code_hash", hash).maybeSingle();
  const { data: a } = m ? { data: null } : await admin.from("admin_invites").select("id, org_id, email, token_hash, expires_at, accepted_at").eq("code_hash", hash).maybeSingle();
  const kind = m ? "member" : "admin";
  const row = m ? { ...m, taken: m.used_at } : a ? { ...a, role: "admin" as const, taken: a.accepted_at } : null;
  if (!row || row.taken || new Date(row.expires_at).getTime() <= now) return null;
  if (parsed.kind === "token" && row.token_hash !== sha256(parsed.token)) return null; // the code matches but the secret does not
  const { data: org } = await admin.from("organizations").select("name").eq("id", row.org_id).maybeSingle();
  if (!org) return null;
  return { kind, id: row.id, orgId: row.org_id, orgName: org.name, role: row.role, email: row.email, expiresAt: row.expires_at, code: parsed.code };
}

export const clientIp = (request: Request): string => (request.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
