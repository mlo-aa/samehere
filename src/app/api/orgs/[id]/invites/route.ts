import { NextResponse } from "next/server";
import { appInviteLink, inviteExpiry, mintAppInvite, prettyCode } from "@/domain/appInvite";
import { appInviteSchema } from "@/domain/invites";
import { inviteLinkBase } from "@/lib/appUrl";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { getAdminContext } from "@/server/context";
import { errorResponse } from "@/server/http";

// An admin (re-checked on the chain) creates an invitation: a role, optionally one email. No email is sent by us or by Supabase: the admin gets a
// link (built from the CURRENT host) and a code to share however they like. Only hashes are stored, so the link is shown once.
export async function POST(request: Request, ctx: RouteContext<"/api/orgs/[id]/invites">) {
  try {
    const { id } = await ctx.params;
    const parsed = appInviteSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid request" }, { status: 400 });
    const { user, org } = await getAdminContext(id);
    const admin = createSupabaseAdmin();
    if (!admin) return NextResponse.json({ error: "Server is not configured" }, { status: 503 });
    if (parsed.data.email) {
      const { data: isMember } = await admin.rpc("email_is_member", { _org: id, _email: parsed.data.email });
      if (isMember === true) return NextResponse.json({ error: "Already a member" }, { status: 409 });
    }
    const minted = mintAppInvite();
    const expiresAt = inviteExpiry();
    const { error } = await admin.from("invites").insert({
      org_id: id, role: parsed.data.role, email: parsed.data.email ?? null, code_hash: minted.codeHash, token_hash: minted.tokenHash, created_by: user.id, expires_at: expiresAt,
    });
    if (error) return NextResponse.json({ error: "Could not create the invitation." }, { status: 400 });
    const link = appInviteLink(inviteLinkBase(process.env, new URL(request.url).origin), minted.token);
    return NextResponse.json({ ok: true, link, code: prettyCode(minted.code), org: org.name, expiresAt, email: parsed.data.email ?? null });
  } catch (e) {
    return errorResponse(e);
  }
}
