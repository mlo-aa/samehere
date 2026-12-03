// Supabase implementations of the passkey stores. Service role only: server code, never imported from the client.
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { AuthenticatorTransport } from "@simplewebauthn/server";
import type { ChallengeStore, PasskeyRow, PasskeyStore, Purpose } from "./passkeys";

export function supabaseChallengeStore(db: SupabaseClient): ChallengeStore {
  return {
    async save(challenge: string, purpose: Purpose, userId: string | null, ttlMs: number) {
      const { error } = await db.from("webauthn_challenges").insert({ challenge, purpose, user_id: userId, expires_at: new Date(Date.now() + ttlMs).toISOString() });
      if (error) throw new Error("Could not start the passkey ceremony");
    },
    async consume(challenge: string, purpose: Purpose, userId: string | null) {
      const { data, error } = await db.rpc("consume_webauthn_challenge", { _challenge: challenge, _purpose: purpose, _user: userId });
      return !error && data === true; // atomic: the database deletes the row, so a second use finds nothing
    },
  };
}

const toRow = (r: Record<string, unknown>): PasskeyRow => ({
  id: r.id as string, userId: r.user_id as string, credentialId: r.credential_id as string, publicKey: r.public_key as string,
  counter: Number(r.counter), transports: (r.transports as AuthenticatorTransport[]) ?? [],
});

export function supabasePasskeyStore(db: SupabaseClient): PasskeyStore {
  return {
    async forUser(userId) {
      const { data, error } = await db.from("user_passkeys").select("*").eq("user_id", userId);
      if (error) throw new Error("Could not read passkeys");
      return (data ?? []).map(toRow);
    },
    async byCredential(credentialId) {
      const { data } = await db.from("user_passkeys").select("*").eq("credential_id", credentialId).maybeSingle();
      return data ? toRow(data) : null;
    },
    async add(row) {
      const { error } = await db.from("user_passkeys").insert({ user_id: row.userId, credential_id: row.credentialId, public_key: row.publicKey, counter: row.counter, transports: row.transports });
      if (error) throw Object.assign(new Error(error.message), { code: error.code });
    },
    async touch(credentialId, counter, at) {
      await db.from("user_passkeys").update({ counter, last_used_at: at.toISOString() }).eq("credential_id", credentialId);
    },
    async remove(userId, rowId) {
      const { data } = await db.from("user_passkeys").delete().eq("id", rowId).eq("user_id", userId).select("id");
      return (data ?? []).length > 0;
    },
  };
}
