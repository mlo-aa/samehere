import { NextResponse } from "next/server";
import { inviteSchema } from "@/domain/invites";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { getAdminContext } from "@/server/context";
import { errorResponse } from "@/server/http";

// An admin (re-checked on the chain) invites an email as solicitante or lector. The database only lets the SERVER write invitations.
export async function POST(request: Request, ctx: RouteContext<"/api/orgs/[id]/invites">) {
  try {
    const { id } = await ctx.params;
    const parsed = inviteSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid request" }, { status: 400 });
    const { user } = await getAdminContext(id);
    const admin = createSupabaseAdmin();
    if (!admin) return NextResponse.json({ error: "Server is not configured" }, { status: 503 });

    // Already a member? Checked with the service role against members and auth.users. Only "member of THIS org" is ever reported.
    const { data: isMember, error: memberError } = await admin.rpc("email_is_member", { _org: id, _email: parsed.data.email });
    if (memberError) return NextResponse.json({ error: "Could not create the invitation." }, { status: 400 });
    if (isMember === true) return NextResponse.json({ error: "Already a member" }, { status: 409 });

    const { error } = await admin.from("pending_invites").insert({ org_id: id, email: parsed.data.email, role: parsed.data.role, invited_by: user.id });
    if (error?.code === "23505") return NextResponse.json({ error: "That email already has a pending invitation." }, { status: 409 });
    if (error) return NextResponse.json({ error: "Could not create the invitation." }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
