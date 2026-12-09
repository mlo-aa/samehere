import { NextResponse } from "next/server";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { getAdminContext } from "@/server/context";
import { errorResponse } from "@/server/http";
import { getLocale } from "@/i18n/server";
import { deliverInvite, mintInviteLink, originOf } from "@/server/inviteLinks";

// Revoke one of the invitations (app invitations first, then the legacy email ones) this admin made in this organization. An id from another organization (or from another admin) is "not found".
export async function DELETE(_request: Request, ctx: RouteContext<"/api/orgs/[id]/invites/[inviteId]">) {
  try {
    const { id, inviteId } = await ctx.params;
    const { user } = await getAdminContext(id);
    const admin = createSupabaseAdmin();
    if (!admin) return NextResponse.json({ error: "Server is not configured" }, { status: 503 });
    const mine = await admin.from("invites").delete().eq("id", inviteId).eq("org_id", id).eq("created_by", user.id).is("used_at", null).select("id");
    if (!mine.error && mine.data?.length) return NextResponse.json({ ok: true });
    const { data, error } = await admin.from("pending_invites").delete().eq("id", inviteId).eq("org_id", id).eq("invited_by", user.id).select("id");
    if (error) return NextResponse.json({ error: "Could not revoke the invitation." }, { status: 400 });
    if (!data?.length) return NextResponse.json({ error: "Invitation not found" }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}

// A new acceptance link for one of this admin's pending invitations (the old one stops working). Only the hash is stored, so a link cannot be shown twice.
export async function PATCH(request: Request, ctx: RouteContext<"/api/orgs/[id]/invites/[inviteId]">) {
  try {
    const { id, inviteId } = await ctx.params;
    const { user, org } = await getAdminContext(id);
    const admin = createSupabaseAdmin();
    if (!admin) return NextResponse.json({ error: "Server is not configured" }, { status: 503 });
    const { tokenHash, link } = mintInviteLink(originOf(request));
    const { data, error } = await admin.from("pending_invites").update({ token_hash: tokenHash }).eq("id", inviteId).eq("org_id", id).eq("invited_by", user.id).select("email");
    if (error) return NextResponse.json({ error: "Could not create the link." }, { status: 400 });
    if (!data?.length) return NextResponse.json({ error: "Invitation not found" }, { status: 404 });
    return NextResponse.json({ ok: true, ...(await deliverInvite({ to: data[0].email, org: org.name, link, locale: await getLocale() })) });
  } catch (e) {
    return errorResponse(e);
  }
}
