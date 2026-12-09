// Resolves an acceptance link to its invitation. Service role; the caller never learns anything about an unknown or malformed token.
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { hashInviteToken, isInviteToken } from "@/domain/inviteLink";

export interface InviteByLink { orgId: string; email: string; orgName: string; kind: "member" | "admin"; role?: "solicitante" | "lector" }

export async function findInviteByToken(admin: SupabaseClient, token: string): Promise<InviteByLink | null> {
  if (!isInviteToken(token)) return null;
  const hash = hashInviteToken(token);
  const { data: m } = await admin.from("pending_invites").select("email, role, org_id").eq("token_hash", hash).maybeSingle();
  const { data: a } = m ? { data: null } : await admin.from("admin_invites").select("email, org_id").eq("token_hash", hash).maybeSingle();
  const row = m ?? a;
  if (!row) return null;
  const { data: org } = await admin.from("organizations").select("name").eq("id", row.org_id).maybeSingle();
  if (!org) return null;
  return { orgId: row.org_id as string, email: row.email, orgName: org.name, kind: m ? "member" : "admin", role: m ? (m.role as "solicitante" | "lector") : undefined };
}
