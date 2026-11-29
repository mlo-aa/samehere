import { NextResponse } from "next/server";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { getAdminContext } from "@/server/context";
import { errorResponse } from "@/server/http";

// Revoke one of the invitations this admin made in this organization. An id from another organization (or from another admin) is "not found".
export async function DELETE(_request: Request, ctx: RouteContext<"/api/orgs/[id]/invites/[inviteId]">) {
  try {
    const { id, inviteId } = await ctx.params;
    const { user } = await getAdminContext(id);
    const admin = createSupabaseAdmin();
    if (!admin) return NextResponse.json({ error: "Server is not configured" }, { status: 503 });
    const { data, error } = await admin.from("pending_invites").delete().eq("id", inviteId).eq("org_id", id).eq("invited_by", user.id).select("id");
    if (error) return NextResponse.json({ error: "Could not revoke the invitation." }, { status: 400 });
    if (!data?.length) return NextResponse.json({ error: "Invitation not found" }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
