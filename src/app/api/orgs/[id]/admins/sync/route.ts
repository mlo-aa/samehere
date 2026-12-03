import { NextResponse } from "next/server";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { declaredTeamOf, getAdminContext } from "@/server/context";
import { errorResponse, readerFor } from "@/server/http";
import { inviteStage } from "@/server/adminTeam";
import { loadInvites, pollarFor, readChainTeam } from "@/server/adminTeamIo";
import { paymentReadiness } from "@/domain/readiness";

// Brings the team screen in line with reality: reads the shared account from the chain, asks Pollar which wallet each invited email
// has, keeps our copy of the threshold in step, and reports where every invitation stands.
export async function POST(_req: Request, ctx: RouteContext<"/api/orgs/[id]/admins/sync">) {
  try {
    const { id } = await ctx.params;
    const admin = createSupabaseAdmin();
    if (!admin) return NextResponse.json({ error: "Server is not configured" }, { status: 503 });
    const c = await getAdminContext(id);
    const reader = readerFor(c.org.chain);
    const chain = await readChainTeam(reader, c.org.multisig_ref);
    if (chain.threshold !== c.org.threshold) await admin.from("organizations").update({ threshold: chain.threshold }).eq("id", id);

    const directory = pollarFor(reader);
    let invites = await loadInvites(admin, id);
    let walletService: "off" | "ok" | "unavailable" = directory ? "ok" : "off";
    if (directory) {
      for (const inv of invites.filter((x) => !x.wallet)) {
        const r = await directory.walletForEmail(c.org.chain, inv.email);
        if (r.status === "found") await admin.from("admin_invites").update({ wallet: r.wallet, wallet_linked_at: new Date().toISOString() }).eq("id", inv.id).is("wallet", null);
        else if (r.status === "unavailable") walletService = "unavailable";
      }
      invites = await loadInvites(admin, id);
    }
    const declared = declaredTeamOf(c.org);
    return NextResponse.json({
      readiness: paymentReadiness(declared, { threshold: chain.threshold, members: chain.members.length }),
      chain: { members: chain.members.length, threshold: chain.threshold }, declared, walletService,
      invites: invites.map((x) => ({ id: x.id, email: x.email, stage: inviteStage(x, chain) })),
    });
  } catch (e) {
    return errorResponse(e);
  }
}
