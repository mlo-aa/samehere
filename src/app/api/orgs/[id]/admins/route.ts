import { NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { declaredTeamOf, getAdminContext } from "@/server/context";
import { errorResponse, readerFor } from "@/server/http";
import { checkReplaceInvite, checkSeat, inviteStage } from "@/server/adminTeam";
import { loadInvites, readChainTeam, treasuryVersion, walletOfUser } from "@/server/adminTeamIo";
import { appInviteLink, inviteExpiry, mintAppInvite, prettyCode } from "@/domain/appInvite";
import { inviteLinkBase } from "@/lib/appUrl";

const Revoke = z.object({ inviteId: z.uuid() });
const Create = z.object({ replaces: z.string().regex(/^G[A-Z2-7]{55}$/).optional() });

// An admin creates an invitation for a future admin: a link + an 8-character code (no email, same as member invitations). This grants NOTHING by
// itself: the person is an admin only once their wallet is a member of the shared account on the chain. Allowed only while the team is being built
// (threshold 1) and a seat is free. The email is filled in when someone accepts, so the wallet steps after that match by it as before.
export async function POST(request: Request, ctx: RouteContext<"/api/orgs/[id]/admins">) {
  try {
    const { id } = await ctx.params;
    const admin = createSupabaseAdmin();
    if (!admin) return NextResponse.json({ error: "Server is not configured" }, { status: 503 });
    const c = await getAdminContext(id);
    const reader = readerFor(c.org.chain);
    const chain = await readChainTeam(reader, c.org.multisig_ref);
    const parsed = Create.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    const replaces = parsed.data.replaces;
    const invites = await loadInvites(admin, id);
    if (replaces) checkReplaceInvite({ version: await treasuryVersion(reader, c.org.multisig_ref), declared: declaredTeamOf(c.org), chain, invites, replaces, caller: await walletOfUser(admin, c.user.id) }); // a swap: no free seat needed
    else checkSeat({ declared: declaredTeamOf(c.org), chain, invites });
    const minted = mintAppInvite();
    const expiresAt = inviteExpiry();
    const { error } = await admin.from("admin_invites").insert({ org_id: id, invited_by: c.user.id, code_hash: minted.codeHash, token_hash: minted.tokenHash, expires_at: expiresAt, ...(replaces ? { replaces_wallet: replaces } : {}) });
    if (error) return NextResponse.json({ error: "Could not save the invitation" }, { status: 500 });
    const link = appInviteLink(inviteLinkBase(process.env, new URL(request.url).origin), minted.token);
    return NextResponse.json({ ok: true, link, code: prettyCode(minted.code), org: c.org.name, expiresAt }, { status: 201 });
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

// A new link + code for an admin invitation nobody accepted yet (the old ones stop working).
export async function PATCH(request: Request, ctx: RouteContext<"/api/orgs/[id]/admins">) {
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
    if (inv.accepted_at) return NextResponse.json({ error: "This invitation was already accepted." }, { status: 409 });
    const minted = mintAppInvite();
    const expiresAt = inviteExpiry();
    const { error } = await admin.from("admin_invites").update({ code_hash: minted.codeHash, token_hash: minted.tokenHash, expires_at: expiresAt }).eq("id", inv.id).eq("org_id", id).is("accepted_at", null);
    if (error) return NextResponse.json({ error: "Could not create the link." }, { status: 400 });
    const link = appInviteLink(inviteLinkBase(process.env, new URL(request.url).origin), minted.token);
    return NextResponse.json({ ok: true, link, code: prettyCode(minted.code), org: c.org.name, expiresAt });
  } catch (e) {
    return errorResponse(e);
  }
}
