import { NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { declaredTeamOf, getAdminContext, loadExpense, loadLedger, treasuryOf } from "@/server/context";
import { errorResponse, readerFor } from "@/server/http";
import { registerProposal, supabaseProposalStore, type RpcClient } from "@/server/proposals";

const Body = z.object({ chainRef: z.string().regex(/^[0-9]{1,12}$/) });

// Step 2: the proposal exists on the chain. It is recorded ONLY if the chain says it pays exactly what the request says.
export async function POST(request: Request, ctx: RouteContext<"/api/orgs/[id]/expenses/[eid]/propose/register">) {
  try {
    const { id, eid } = await ctx.params;
    const parsed = Body.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    const admin = createSupabaseAdmin();
    if (!admin) return NextResponse.json({ error: "Server is not configured" }, { status: 503 });
    const c = await getAdminContext(id);
    const { expense, proposal } = await loadExpense(c, eid);
    await registerProposal(
      { reader: readerFor(c.org.chain), store: supabaseProposalStore(admin as unknown as RpcClient, id) },
      { treasury: treasuryOf(c.org), expense, ledger: await loadLedger(c), hasProposal: !!proposal, chainRef: parsed.data.chainRef, createdBy: c.member.id, declared: declaredTeamOf(c.org) },
    );
    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}
