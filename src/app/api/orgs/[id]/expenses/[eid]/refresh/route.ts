import { NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { declaredTeamOf, getOrgContext, loadExpense, treasuryOf } from "@/server/context";
import { errorResponse, readerFor } from "@/server/http";
import { SingleFlight } from "@/server/singleFlight";
import { supabaseProposalStore, syncProposal, type RpcClient, type SyncResult } from "@/server/proposals";

const Body = z.object({ signature: z.string().min(40).max(100).optional() }).optional();
const flight = new SingleFlight<SyncResult>(2000);

// Brings the request in line with what the chain says (votes, rejection, execution) and, for an executed payment,
// verifies it on the chain before marking it paid. Any member may call it; a signature from the browser is only a hint.
export async function POST(request: Request, ctx: RouteContext<"/api/orgs/[id]/expenses/[eid]/refresh">) {
  try {
    const { id, eid } = await ctx.params;
    const parsed = Body.safeParse(await request.json().catch(() => undefined));
    const admin = createSupabaseAdmin();
    if (!admin) return NextResponse.json({ error: "Server is not configured" }, { status: 503 });
    const c = await getOrgContext(id);
    const { expense, proposal } = await loadExpense(c, eid);
    if (!proposal) return NextResponse.json({ expense: expense.status, chain: null });
    const clientSignature = parsed.success ? parsed.data?.signature : undefined;
    const { value } = await flight.run(`${eid}:${clientSignature ?? ""}`, () => syncProposal(
      { reader: readerFor(c.org.chain), store: supabaseProposalStore(admin as unknown as RpcClient, id) },
      { treasury: treasuryOf(c.org), expense, proposal: { chainRef: proposal.chainRef }, clientSignature, declared: declaredTeamOf(c.org) },
    ), { force: !!clientSignature });
    return NextResponse.json(value);
  } catch (e) {
    return errorResponse(e);
  }
}
