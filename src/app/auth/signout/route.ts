import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { createSupabaseServer } from "@/lib/supabase/server";
import { forgetPasskeySession } from "@/server/passkeySessionStore";

export async function POST(request: Request) {
  const supabase = await createSupabaseServer();
  // Read the session id BEFORE signing out, then drop its passkey row (best effort: the row is harmless once the session is gone).
  const sessionId = supabase ? (await supabase.auth.getClaims()).data?.claims?.session_id : null;
  const admin = createSupabaseAdmin();
  if (admin && typeof sessionId === "string") await forgetPasskeySession(admin, sessionId).catch(() => {});
  await supabase?.auth.signOut();
  (await cookies()).delete("samehere-pk-session"); // legacy cookie of the first passkeys release; nothing reads it any more
  return NextResponse.redirect(new URL("/", request.url), { status: 303 });
}
