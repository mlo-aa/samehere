// Server-side memory of which sessions came from a passkey (table passkey_sessions, migration 0007). Service role only.
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { IsPasskeySession } from "@/lib/sessionMarker";

export async function recordPasskeySession(db: SupabaseClient, sessionId: string, userId: string): Promise<void> {
  const { error } = await db.rpc("record_passkey_session", { _session: sessionId, _user: userId });
  if (error) throw new Error("Could not record the session");
}

export async function forgetPasskeySession(db: SupabaseClient, sessionId: string): Promise<void> {
  await db.from("passkey_sessions").delete().eq("session_id", sessionId);
}

/** Lookup used by getSessionAmr. Throws when the database cannot be asked, so trustedAmr fails closed. */
export const isPasskeySessionIn = (db: SupabaseClient): IsPasskeySession => async (sessionId) => {
  const { data, error } = await db.from("passkey_sessions").select("session_id").eq("session_id", sessionId).maybeSingle();
  if (error) throw new Error("Could not read the session");
  return !!data;
};

