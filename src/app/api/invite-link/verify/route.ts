import { NextResponse } from "next/server";
import { z } from "zod";
import { hashInviteToken } from "@/domain/inviteLink";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { createSupabaseServer } from "@/lib/supabase/server";
import { findInviteByToken } from "@/server/inviteLookup";
import { takeRateLimit } from "@/server/sharedRateLimit";

const Body = z.object({ token: z.string().max(100), code: z.string().regex(/^\d{6}$/) });

// Public: whoever holds the invitation link types the 6-digit code that was emailed to the INVITED address. The address never leaves the
// server (the page only knows it masked): it is read from the invitation, so the code can only sign in as that mailbox. On success the
// session cookie is set here; the page then goes to /auth/claim, which claims the invitation (an email code counts like an email link).
export async function POST(request: Request) {
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const admin = createSupabaseAdmin();
  const supabase = await createSupabaseServer();
  if (!admin || !supabase) return NextResponse.json({ error: "Server is not configured" }, { status: 503 });
  const invite = await findInviteByToken(admin, parsed.data.token);
  if (!invite) return NextResponse.json({ error: "This invitation link is not valid anymore." }, { status: 404 });
  const limit = await takeRateLimit(admin, `invite-code:${hashInviteToken(parsed.data.token)}`, 10, 3600);
  if (limit !== "ok") return NextResponse.json({ error: limit === "limited" ? "Too many attempts. Try again later." : "Could not verify the code. Try again later.", code: "over_request_rate_limit" }, { status: limit === "limited" ? 429 : 503 });
  const { error } = await supabase.auth.verifyOtp({ email: invite.email, token: parsed.data.code, type: "email" });
  if (error) return NextResponse.json({ error: error.message, code: (error as { code?: string }).code ?? "otp_expired" }, { status: 400 });
  return NextResponse.json({ ok: true });
}
