import { NextResponse } from "next/server";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { declaredTeamOf, getAdminContext } from "@/server/context";
import { errorResponse, readerFor } from "@/server/http";
import { inviteStage, teamIsComplete } from "@/server/adminTeam";
import { loadInvites, readChainTeam, walletForEmail } from "@/server/adminTeamIo";
import { paymentReadiness } from "@/domain/readiness";

// Brings the team screen in line with reality: reads the shared account from the chain, looks up the verified wallet of each invited email, keeps our copy of the threshold in step, and reports where every invitation stands.
export async function POST(_req: Request, ctx: RouteContext<"/api/orgs/[id]/admins/sync">) {
  try {
    const { id } = await ctx.params;
    const admin = createSupabaseAdmin();
    if (!admin) return NextResponse.json({ error: "Server is not configured" }, { status: 503 });
    const c = await getAdminContext(id);
    const reader = readerFor(c.org.chain);
    const chain = await readChainTeam(reader, c.org.multisig_ref);
    if (chain.threshold !== c.org.threshold) await admin.from("organizations").update({ threshold: chain.threshold }).eq("id", id);

    let invites = await loadInvites(admin, id);
    for (const inv of invites.filter((x) => !x.wallet && x.email)) { // an invitation nobody accepted yet has no email, hence no wallet
      const wallet = await walletForEmail(admin, inv.email as string);
      if (wallet) await admin.from("admin_invites").update({ wallet, wallet_linked_at: new Date().toISOString() }).eq("id", inv.id).is("wallet", null);
    }
    // The chain is the authority: an invitation whose wallet is already a member of the shared account is "added", whether or not the person opened the app yet.
    // One call, one transaction: mark the invitations whose wallet is now on the shared account AND finish accepting them (accepted_*, members row, event).
    await admin.rpc("seat_admin_invites", { _org: id, _wallets: chain.members });
    invites = await loadInvites(admin, id);
    await admin.rpc("sync_team_roles", { _org: id, _wallets: chain.members }); // roles follow the chain: a replaced admin becomes a reader, the newcomer an admin
    const declared = declaredTeamOf(c.org);
    return NextResponse.json({
      readiness: paymentReadiness(declared, { threshold: chain.threshold, members: chain.members.length }),
      chain: { members: chain.members.length, threshold: chain.threshold }, declared, replaceAllowed: teamIsComplete(declared, chain),
      invites: invites.map((x) => ({ id: x.id, email: x.email, accepted: !!x.accepted_at || !!x.email, stage: inviteStage(x, chain), replaces: x.replaces_wallet ?? null })),
    });
  } catch (e) {
    return errorResponse(e);
  }
}
