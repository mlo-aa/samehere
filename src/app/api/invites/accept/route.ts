import { NextResponse } from "next/server";
import { z } from "zod";
import { validateCredentials } from "@/lib/authForm";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { createSupabaseServer } from "@/lib/supabase/server";
import { clientIp, findAppInvite } from "@/server/appInvites";
import { takeRateLimit } from "@/server/sharedRateLimit";

const Body = z.object({
  input: z.string().max(100),
  mode: z.enum(["session", "signup", "signin"]).default("session"),
  email: z.string().max(254).optional(),
  password: z.string().max(200).optional(),
});

// Accepts an invitation. Signed in already -> "session". Otherwise the person signs up (the account is created CONFIRMED by the server: the
// invitation is the proof, so no email is sent) or signs in with email + password, and the invitation is redeemed for that account in the same call.
// Redeeming is atomic and single use (accept_app_invite), so a code that was just taken fails for the second person.
export async function POST(request: Request) {
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const { input, mode } = parsed.data;
  const admin = createSupabaseAdmin();
  const supabase = await createSupabaseServer();
  if (!admin || !supabase) return NextResponse.json({ error: "Server is not configured" }, { status: 503 });
  const limit = await takeRateLimit(admin, `invite-accept:${clientIp(request)}`, 20, 3600);
  if (limit !== "ok") return NextResponse.json({ error: limit === "limited" ? "Too many attempts. Try again later." : "Something went wrong. Try again in a moment." }, { status: limit === "limited" ? 429 : 503 });

  const invite = await findAppInvite(admin, input);
  if (!invite) return NextResponse.json({ error: "This invitation is not valid anymore." }, { status: 404 });

  let user = (await supabase.auth.getUser()).data.user;
  if (!user) {
    if (mode === "session") return NextResponse.json({ error: "Sign in first" }, { status: 401 });
    const email = (parsed.data.email ?? "").trim().toLowerCase();
    const password = parsed.data.password ?? "";
    const invalid = validateCredentials(email, password);
    if (invalid) return NextResponse.json({ error: invalid }, { status: 400 });
    if (invite.email && invite.email !== email) return NextResponse.json({ error: "This invitation is for another email address." }, { status: 403 });
    if (mode === "signup") {
      const { error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
      if (error) {
        const exists = error.code === "email_exists" || /already|registered/i.test(error.message);
        return NextResponse.json({ error: exists ? "There is already an account with that email. Sign in instead." : "Could not create the account. Try again." }, { status: exists ? 409 : 400 });
      }
    }
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error || !data.user) return NextResponse.json({ error: "Wrong email or password." }, { status: 401 });
    user = data.user;
  } else if (invite.email && invite.email !== (user.email ?? "").toLowerCase()) {
    return NextResponse.json({ error: "This invitation is for another email address." }, { status: 403 });
  }

  // A member invitation makes the person a member right away. An admin invitation only binds the account to it: the wallet steps (open the
  // wallet, an admin adds it to the shared account, activation) happen next, on /app/admin-invite.
  const { data: orgId, error } = invite.kind === "admin"
    ? await admin.rpc("accept_admin_invite", { _invite: invite.id, _user: user.id })
    : await admin.rpc("accept_app_invite", { _invite: invite.id, _user: user.id });
  if (error || typeof orgId !== "string") return NextResponse.json({ error: "This invitation is not valid anymore." }, { status: 410 });
  return NextResponse.json({ ok: true, orgId, next: invite.kind === "admin" ? `/app/admin-invite?org=${orgId}` : `/orgs/${orgId}` });
}
