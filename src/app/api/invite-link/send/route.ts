import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { hashInviteToken } from "@/domain/inviteLink";
import { appBaseUrl } from "@/lib/appUrl";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { getSupabaseEnv } from "@/lib/supabase/env";
import { findInviteByToken } from "@/server/inviteLookup";
import { takeRateLimit } from "@/server/sharedRateLimit";

const Body = z.object({ token: z.string().max(100) });

// Public: whoever holds the link asks for a sign-in link to be emailed to the invited address. The mailbox, not the link, is the proof:
// the existing rule still decides (an invitation is claimed by a session that came from an email link to that address).
export async function POST(request: Request) {
  const parsed = Body.safeParse(await request.json().catch(() => null));
  const env = getSupabaseEnv();
  const admin = createSupabaseAdmin();
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  if (!env || !admin) return NextResponse.json({ error: "Server is not configured" }, { status: 503 });
  const invite = await findInviteByToken(admin, parsed.data.token);
  if (!invite) return NextResponse.json({ error: "This invitation link is not valid anymore." }, { status: 404 });
  const limit = await takeRateLimit(admin, `invite-link:${hashInviteToken(parsed.data.token)}`, 3, 3600);
  if (limit !== "ok") return NextResponse.json({ error: limit === "limited" ? "Too many attempts. Try again later." : "Could not send the link. Try again later." }, { status: limit === "limited" ? 429 : 503 });
  const anon = createClient(env.url, env.anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await anon.auth.signInWithOtp({ email: invite.email, options: { emailRedirectTo: `${appBaseUrl(process.env, new URL(request.url).origin)}/auth/callback?next=${encodeURIComponent(`/orgs/${invite.orgId}`)}` } });
  if (error) return NextResponse.json({ error: "Could not send the link. Try again later." }, { status: 502 });
  return NextResponse.json({ ok: true });
}
