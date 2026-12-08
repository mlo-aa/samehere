import { walletLabels } from "@/server/teamLabels";
import { NextResponse } from "next/server";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { declaredTeamOf, getAdminContext } from "@/server/context";
import { errorResponse, readerFor } from "@/server/http";
import { ChainUnavailableError } from "@/server/auth";
import { teamIsComplete } from "@/server/adminTeam";

// What the "change the team" screen shows: who the admins are (from the chain), the open replacement proposals, a pending emergency
// recovery, and who could be named in one. Treasuries made with the first contract come back as `version: 1`: they cannot rotate admins.
// It also keeps our roles in step with the chain (a replaced admin becomes a reader, the newcomer an admin).
export async function POST(_req: Request, ctx: RouteContext<"/api/orgs/[id]/team/control">) {
  try {
    const { id } = await ctx.params;
    const admin = createSupabaseAdmin();
    if (!admin) return NextResponse.json({ error: "Server is not configured" }, { status: 503 });
    const c = await getAdminContext(id);
    const reader = readerFor(c.org.chain);
    if (!reader.getTeamControl) return NextResponse.json({ version: 1 });
    let control;
    try { control = await reader.getTeamControl(c.org.multisig_ref); } catch { throw new ChainUnavailableError(); }
    if (control.version < 2) return NextResponse.json({ version: 1, declared: declaredTeamOf(c.org) });
    await admin.rpc("sync_team_roles", { _org: id, _wallets: control.members });
    const { data: rows } = await admin.from("members").select("display_name, wallet, role, user_id").eq("org_id", id);
    const { data: wallets } = await admin.from("user_wallets").select("user_id, wallet").in("user_id", (rows ?? []).map((r) => r.user_id).filter(Boolean) as string[]);
    const walletOf = new Map((wallets ?? []).map((w) => [w.user_id as string, w.wallet as string]));
    const { data: inv } = await admin.from("admin_invites").select("wallet, email").eq("org_id", id).not("wallet", "is", null);
    const names = walletLabels({ members: (rows ?? []) as never, userWallets: [...walletOf].map(([user_id, wallet]) => ({ user_id, wallet })), invites: (inv ?? []) as never });
    const named = (w: string) => ({ wallet: w, name: names.get(w) ?? null });
    return NextResponse.json({
      version: control.version, now: Math.floor(Date.now() / 1000), declared: declaredTeamOf(c.org), threshold: control.threshold,
      owner: control.owner ? named(control.owner) : null,
      members: control.members.map(named),
      // A replacement cannot be approved or applied while the team is incomplete (see /team/vote-check); `blocked` lets the screen say so.
      proposals: control.proposals.map((p) => ({ ...p, old: p.old ? named(p.old) : undefined, to: p.to ? named(p.to) : undefined, blocked: p.kind === "replace" && !teamIsComplete(declaredTeamOf(c.org), { members: control.members, threshold: control.threshold }) })),
      recovery: control.recovery ? { ...control.recovery, admins: control.recovery.admins.map(named) } : null,
      // who the owner could name in an emergency recovery: people of this organization with a wallet we verified
      candidates: [...names.keys()].map(named),
    });
  } catch (e) {
    return errorResponse(e);
  }
}
