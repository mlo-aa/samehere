// A session created by a passkey proves "this is the person who registered the passkey", NOT "this person controls the mailbox".
// Supabase labels the session it creates from our server-side token as an email-OTP session, so we remember which session id came
// from a passkey and treat it as a non-email-link session (it must never be able to claim email invitations).
export const PASSKEY_SESSION_COOKIE = "samehere-pk-session";

/** The `amr` to trust for a session: nothing that looks like an email link when the session was created by a passkey. */
export function trustedAmr(claims: { amr?: unknown; session_id?: unknown } | null | undefined, markedSessionId: string | undefined): unknown {
  if (!claims) return undefined;
  if (markedSessionId && typeof claims.session_id === "string" && claims.session_id === markedSessionId) return [{ method: "passkey" }];
  return claims.amr;
}

/** The `session_id` claim of a Supabase access token. We just minted the token, so decoding without verifying is enough here. */
export function sessionIdOf(accessToken: string): string | null {
  try {
    const payload = JSON.parse(Buffer.from(accessToken.split(".")[1] ?? "", "base64url").toString("utf8")) as { session_id?: unknown };
    return typeof payload.session_id === "string" ? payload.session_id : null;
  } catch { return null; }
}
