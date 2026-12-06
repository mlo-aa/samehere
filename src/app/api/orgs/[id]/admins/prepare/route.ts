import { NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { declaredTeamOf, getAdminContext } from "@/server/context";
import { errorResponse, readerFor } from "@/server/http";
import { TeamError, planAddMember, planFinishThreshold, planReplace } from "@/server/adminTeam";
import { loadInvites, readChainTeam, treasuryVersion, walletForEmail } from "@/server/adminTeamIo";

const Body = z.union([z.object({ inviteId: z.uuid() }), z.object({ finish: z.literal(true) })]);

// Step 1 of putting an invited person on the shared account: says exactly what the admin's wallet must sign. The wallet to add is
// read again right now from the verified wallet of that email, never taken from the browser or from an old copy.
export async function POST(request: Request, ctx: RouteContext<"/api/orgs/[id]/admins/prepare">) {
  try {
    const { id } = await ctx.params;
    const admin = createSupabaseAdmin();
    if (!admin) return NextResponse.json({ error: "Server is not configured" }, { status: 503 });
    const c = await getAdminContext(id);
    const parsed = Body.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    const reader = readerFor(c.org.chain);
    if ("finish" in parsed.data) {
      // Stuck setup: all seats filled but the approvals still low. No new member, just the declared threshold.
      return NextResponse.json({ plan: planFinishThreshold({ declared: declaredTeamOf(c.org), chain: await readChainTeam(reader, c.org.multisig_ref) }) });
    }
    const inviteId = parsed.data.inviteId;
    const inv = (await loadInvites(admin, id)).find((x) => x.id === inviteId);
    if (!inv) return NextResponse.json({ error: "Invitation not found" }, { status: 404 });
    const wallet = inv.email ? await walletForEmail(admin, inv.email) : null;
    if (!wallet) throw new TeamError("This person has not opened their wallet yet. Ask them to open the invitation link and sign in to samehere.", 409, "no_wallet");
    if (inv.wallet !== wallet) await admin.from("admin_invites").update({ wallet, wallet_linked_at: new Date().toISOString() }).eq("id", inv.id);
    const chain = await readChainTeam(reader, c.org.multisig_ref);
    if (inv.replaces_wallet) return NextResponse.json({ plan: planReplace({ version: await treasuryVersion(reader, c.org.multisig_ref), chain, invite: { ...inv, wallet } }) }); // swap an admin: needs the team's approvals
    return NextResponse.json({ plan: planAddMember({ declared: declaredTeamOf(c.org), chain, invite: { ...inv, wallet } }) });
  } catch (e) {
    return errorResponse(e);
  }
}
