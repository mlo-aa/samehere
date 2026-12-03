import { NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { declaredTeamOf, getAdminContext } from "@/server/context";
import { errorResponse, readerFor } from "@/server/http";
import { TeamError, planAddMember, planFinishThreshold } from "@/server/adminTeam";
import { loadInvites, pollarFor, readChainTeam } from "@/server/adminTeamIo";

const Body = z.union([z.object({ inviteId: z.uuid() }), z.object({ finish: z.literal(true) })]);

// Step 1 of putting an invited person on the shared account: says exactly what the admin's wallet must sign. The wallet to add is
// asked from Pollar again right now (the verified email's wallet), never taken from the browser or from an old copy.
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
    const directory = pollarFor(reader);
    if (!directory) return NextResponse.json({ error: "Email wallets are not set up on this server.", code: "wallet_service_off" }, { status: 503 });
    const found = await directory.walletForEmail(c.org.chain, inv.email);
    if (found.status === "unavailable") return NextResponse.json({ error: "The wallet service is not available right now. Try again in a moment.", code: "wallet_service_unavailable" }, { status: 502 });
    if (found.status === "not_found") throw new TeamError("This person has not created their wallet yet. Ask them to sign in with that email.", 409, "no_wallet");
    if (inv.wallet !== found.wallet) await admin.from("admin_invites").update({ wallet: found.wallet, wallet_linked_at: new Date().toISOString() }).eq("id", inv.id);
    const chain = await readChainTeam(reader, c.org.multisig_ref);
    return NextResponse.json({ plan: planAddMember({ declared: declaredTeamOf(c.org), chain, invite: { ...inv, wallet: found.wallet } }) });
  } catch (e) {
    return errorResponse(e);
  }
}
