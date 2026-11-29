import { NextResponse } from "next/server";
import { getAdminContext } from "@/server/context";
import { errorResponse } from "@/server/http";

// Revoke a pending invitation.
export async function DELETE(_request: Request, ctx: RouteContext<"/api/orgs/[id]/invites/[inviteId]">) {
  try {
    const { id, inviteId } = await ctx.params;
    const { supabase } = await getAdminContext(id);
    const { data, error } = await supabase.from("pending_invites").delete().eq("id", inviteId).eq("org_id", id).select("id");
    if (error) return NextResponse.json({ error: "Could not revoke the invitation." }, { status: 400 });
    if (!data?.length) return NextResponse.json({ error: "Invitation not found" }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
