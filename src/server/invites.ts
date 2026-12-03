// Simple invitations (migrations 0003 and 0004): no tokens, no emails sent. An admin writes who may join and as what, and the
// SERVER (service role) is the only writer. Never import this from client code.
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { canClaimInvites } from "@/domain/invites";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { trustedAmr } from "@/lib/sessionMarker";
import { isPasskeySessionIn } from "./passkeySessionStore";

/** How the current session authenticated (`amr` claim of its JWT). Empty when it cannot be read. */
export async function getSessionAmr(supabase: SupabaseClient): Promise<unknown> {
  const { data } = await supabase.auth.getClaims();
  // A session created by a passkey carries an email-OTP label from Supabase; it must not count as an email link (see lib/sessionMarker).
  // Looked up in the database, never in a cookie. Without the service role nothing can claim invitations anyway, so "not a passkey" is safe.
  const admin = createSupabaseAdmin();
  return trustedAmr(data?.claims, admin ? isPasskeySessionIn(admin) : async () => false);
}

/**
 * Turns the invitations for this user's email into memberships. Only when the email is confirmed AND this very session came from
 * an email link (otp / magiclink): a password session, or an account created with "Confirm email" off, never claims.
 * Best effort: a failure must never block signing in, so it returns 0 instead of throwing. Without the right proof it does not
 * even call the database.
 */
export async function claimInvitesFor(user: { id: string; email_confirmed_at?: string | null }, amr: unknown): Promise<number> {
  if (!canClaimInvites({ emailConfirmedAt: user.email_confirmed_at, amr })) return 0;
  const admin = createSupabaseAdmin();
  if (!admin) return 0;
  const { data, error } = await admin.rpc("accept_invites_for_user", { _user: user.id });
  if (error) { console.error(`claim invites failed: ${error.code ?? "error"}`); return 0; }
  return typeof data === "number" ? data : 0;
}
