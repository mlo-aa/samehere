// Simple invitations (migration 0003): no tokens, no emails sent. An admin writes who may join and as what.
import "server-only";
import { createSupabaseAdmin } from "@/lib/supabase/admin";

/**
 * Turns the invitations for this user's email into memberships (confirmed email only, idempotent). Best effort: a failure
 * here must never block signing in, so it returns 0 instead of throwing.
 */
export async function claimInvitesFor(user: { id: string; email_confirmed_at?: string | null }): Promise<number> {
  if (!user.email_confirmed_at) return 0;
  const admin = createSupabaseAdmin();
  if (!admin) return 0;
  const { data, error } = await admin.rpc("accept_invites_for_user", { _user: user.id });
  if (error) { console.error(`claim invites failed: ${error.code ?? "error"}`); return 0; }
  return typeof data === "number" ? data : 0;
}
