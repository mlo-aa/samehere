import { NextResponse } from "next/server";
import { z } from "zod";
import { maskEmail } from "@/domain/inviteLink";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { clientIp, findAppInvite } from "@/server/appInvites";
import { takeRateLimit } from "@/server/sharedRateLimit";

const Body = z.object({ input: z.string().max(100) });

// Public: whoever holds a code or a link may ask "which organization and role is this?". It never reveals more (the email stays masked).
export async function POST(request: Request) {
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const admin = createSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: "Server is not configured" }, { status: 503 });
  const limit = await takeRateLimit(admin, `invite-lookup:${clientIp(request)}`, 30, 3600);
  if (limit !== "ok") return NextResponse.json({ error: limit === "limited" ? "Too many attempts. Try again later." : "Something went wrong. Try again in a moment." }, { status: limit === "limited" ? 429 : 503 });
  const invite = await findAppInvite(admin, parsed.data.input);
  if (!invite) return NextResponse.json({ error: "This invitation is not valid anymore." }, { status: 404 });
  return NextResponse.json({ ok: true, input: parsed.data.input.trim(), org: invite.orgName, role: invite.role, email: invite.email ? maskEmail(invite.email) : null });
}
