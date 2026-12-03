// Creates the Supabase session of a user who just proved a passkey, on the server. The service role never leaves it: we ask Supabase for
// a one-time email-link token for that user and redeem it right here with the cookie-bound client, which sets the session cookies.
import "server-only";
import { cookies } from "next/headers";
import { PASSKEY_SESSION_COOKIE, sessionIdOf } from "@/lib/sessionMarker";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { createSupabaseServer } from "@/lib/supabase/server";
import { PasskeyError } from "./passkeys";

export async function startSessionFor(userId: string): Promise<void> {
  const admin = createSupabaseAdmin();
  const supabase = await createSupabaseServer();
  if (!admin || !supabase) throw new Error("Server is not configured");
  const { data: found } = await admin.auth.admin.getUserById(userId);
  const user = found?.user;
  // Redeeming the token marks the email as confirmed: a passkey must never do that for an address that was never confirmed.
  if (!user?.email || !user.email_confirmed_at) throw new PasskeyError("Confirm your email first, then you can use your passkey.", 403, "unverified");
  const { data: link, error } = await admin.auth.admin.generateLink({ type: "magiclink", email: user.email });
  const tokenHash = link?.properties?.hashed_token;
  if (error || !tokenHash) throw new Error("Could not start the session");
  const { data: session, error: verifyError } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: "magiclink" });
  if (verifyError || !session.session) throw new Error("Could not start the session");
  // Remember which session came from a passkey, so it cannot claim email invitations (see lib/sessionMarker).
  const sessionId = sessionIdOf(session.session.access_token);
  if (sessionId) (await cookies()).set(PASSKEY_SESSION_COOKIE, sessionId, { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 30 });
}
