import { NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { declaredTeamOf, getAdminContext } from "@/server/context";
import { errorResponse, readerFor } from "@/server/http";
import { checkInvite, inviteStage } from "@/server/adminTeam";
import { loadInvites, readChainTeam } from "@/server/adminTeamIo";

const Invite = z.object({ email: z.string().trim().max(254) });
const Revoke = z.object({ inviteId: z.uuid() });

// An admin writes the email of a future admin. This grants NOTHING by itself: the person is an admin only once their wallet is a
// member of the shared account on the chain. Allowed only while the team is being built (threshold 1) and a seat is free.
export async function POST(request: Request, ctx: RouteContext<"/api/orgs/[id]/admins">) {
  try {
    const { id } = await ctx.params;
    const admin = createSupabaseAdmin();
    if (!admin) return NextResponse.json({ error: "Server is not configured" }, { status: 503 });
    const c = await getAdminContext(id);
    const parsed = Invite.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    const chain = await readChainTeam(readerFor(c.org.chain), c.org.multisig_ref);
    const invites = await loadInvites(admin, id);
    const email = parsed.data.email.toLowerCase();
    const { data: isMember } = await admin.rpc("email_is_member", { _org: id, _email: email });
    const clean = checkInvite({ declared: declaredTeamOf(c.org), chain, invites, email, memberEmails: isMember === true ? [email] : [] });
    const { error } = await admin.from("admin_invites").insert({ org_id: id, email: clean, invited_by: c.user.id });
    if (error) return NextResponse.json({ error: error.code === "23505" ? "That email already has an invitation." : "Could not save the invitation" }, { status: error.code === "23505" ? 409 : 500 });
    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}

// Withdraws an invitation that is not on the shared account yet.
export async function DELETE(request: Request, ctx: RouteContext<"/api/orgs/[id]/admins">) {
  try {
    const { id } = await ctx.params;
    const admin = createSupabaseAdmin();
    if (!admin) return NextResponse.json({ error: "Server is not configured" }, { status: 503 });
    const c = await getAdminContext(id);
    const parsed = Revoke.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    const chain = await readChainTeam(readerFor(c.org.chain), c.org.multisig_ref);
    const inv = (await loadInvites(admin, id)).find((x) => x.id === parsed.data.inviteId);
    if (!inv) return NextResponse.json({ error: "Invitation not found" }, { status: 404 });
    if (["on_chain", "active"].includes(inviteStage(inv, chain))) return NextResponse.json({ error: "This person is already on the shared account." }, { status: 409 });
    await admin.from("admin_invites").delete().eq("id", inv.id).eq("org_id", id);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
