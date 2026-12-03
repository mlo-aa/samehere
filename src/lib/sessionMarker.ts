// A session created by a passkey proves "this is the person who registered the passkey", NOT "this person controls the mailbox".
// Supabase labels the session it creates from our server-side token as an email-OTP session, so the server remembers (table
// passkey_sessions, migration 0007) which session ids came from a passkey and treats them as non-email-link sessions: they must never
// claim email invitations. The browser cannot influence this: it is keyed by the session_id claim of a verified access token.

/** Is this session id one the server created for a passkey sign-in? Must throw (or return true) when it cannot tell. */
export type IsPasskeySession = (sessionId: string) => Promise<boolean>;

/**
 * The `amr` to trust for a session. FAILS CLOSED: if the lookup errors, or the token has no session id, we cannot rule out a passkey
 * session, so the otp label is not trusted (a real email link then simply signs in again; it claims on the next link).
 */
export async function trustedAmr(claims: { amr?: unknown; session_id?: unknown } | null | undefined, isPasskeySession: IsPasskeySession): Promise<unknown> {
  if (!claims) return undefined;
  if (typeof claims.session_id !== "string") return [{ method: "unknown" }];
  try {
    return (await isPasskeySession(claims.session_id)) ? [{ method: "passkey" }] : claims.amr;
  } catch {
    return [{ method: "unknown" }];
  }
}

/** The `session_id` claim of a Supabase access token. We just minted the token, so decoding without verifying is enough here. */
export function sessionIdOf(accessToken: string): string | null {
  try {
    const payload = JSON.parse(Buffer.from(accessToken.split(".")[1] ?? "", "base64url").toString("utf8")) as { session_id?: unknown };
    return typeof payload.session_id === "string" ? payload.session_id : null;
  } catch { return null; }
}
