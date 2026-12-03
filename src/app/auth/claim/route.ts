import { NextResponse } from "next/server";
import { safeNext } from "@/lib/authForm";
import { createSupabaseServer } from "@/lib/supabase/server";
import { claimInvitesFor, getSessionAmr } from "@/server/invites";

// After a session was made in the browser with an email CODE (verifyOtp): claims the invitations for that mailbox, as the magic link
// callback does, then goes to `next` (same-origin paths only). Only a session that came from an email code or link can claim.
export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const next = safeNext(searchParams.get("next") ?? "/app", origin);
  const supabase = await createSupabaseServer();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  if (!supabase || !user) return NextResponse.redirect(`${origin}/login?error=auth`);
  await claimInvitesFor(user, await getSessionAmr(supabase));
  return NextResponse.redirect(`${origin}${next}`);
}
