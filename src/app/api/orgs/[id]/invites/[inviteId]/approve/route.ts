import { NextResponse } from "next/server";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { getAdminContext } from "@/server/context";
import { errorResponse } from "@/server/http";

// An admin lets an invitee in even though their email is not confirmed yet (the account must already exist).
export async function POST(_request: Request, ctx: RouteContext<"/api/orgs/[id]/invites/[inviteId]/approve">) {
  try {
    const { id, inviteId } = await ctx.params;
    const { supabase, user } = await getAdminContext(id);
    const admin = createSupabaseAdmin();
    if (!admin) return NextResponse.json({ error: "Server is not configured" }, { status: 503 });
    // The invite must belong to THIS org (read with the admin's own session, so RLS decides).
    const { data: inv } = await supabase.from("pending_invites").select("id").eq("id", inviteId).eq("org_id", id).maybeSingle();
    if (!inv) return NextResponse.json({ error: "Invitation not found" }, { status: 404 });
    const { error } = await admin.rpc("approve_invite", { _invite: inviteId, _approved_by: user.id });
    if (error?.code === "P0002") return NextResponse.json({ error: "That person has not created an account yet." }, { status: 409 });
    if (error) return NextResponse.json({ error: "Could not approve the invitation." }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
