import { NextResponse } from "next/server";
import { z } from "zod";
import { declaredTeamOf, getAdminContext } from "@/server/context";
import { errorResponse, readerFor } from "@/server/http";
import { ChainUnavailableError } from "@/server/auth";
import { checkReplaceVote } from "@/server/adminTeam";

const Body = z.object({ proposalId: z.string().regex(/^\d{1,18}$/), action: z.enum(["approve", "apply"]) });

// Asked by the browser right before the wallet signs an approval or the execution of a team proposal. A replacement is refused (409 team_incomplete)
// while the team has fewer admins on the chain than it declared: with the approvals still at 1, one signature would swap the admin. The chain is read
// again here; nothing from the browser decides it. Rejecting is never blocked: it is how a stale proposal is cancelled.
export async function POST(request: Request, ctx: RouteContext<"/api/orgs/[id]/team/vote-check">) {
  try {
    const { id } = await ctx.params;
    const c = await getAdminContext(id);
    const parsed = Body.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    const reader = readerFor(c.org.chain);
    if (!reader.getTeamControl) return NextResponse.json({ ok: true });
    let control;
    try { control = await reader.getTeamControl(c.org.multisig_ref); } catch { throw new ChainUnavailableError(); }
    const proposal = control.proposals.find((p) => String(p.id) === parsed.data.proposalId);
    if (proposal?.kind === "replace") checkReplaceVote({ declared: declaredTeamOf(c.org), chain: { members: control.members, threshold: control.threshold } });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
