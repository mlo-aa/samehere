import { NextResponse } from "next/server";
import { declaredTeamOf, getAdminContext, loadExpense, loadLedger, treasuryOf } from "@/server/context";
import { errorResponse, readerFor } from "@/server/http";
import { prepareProposal } from "@/server/proposals";

// Step 1 of proposing a payment: an administrator (re-checked against the multisig on-chain) asks what to sign.
// Refuses when the fund or the treasury would end up with negative free money.
export async function POST(_req: Request, ctx: RouteContext<"/api/orgs/[id]/expenses/[eid]/propose/prepare">) {
  try {
    const { id, eid } = await ctx.params;
    const c = await getAdminContext(id);
    const { expense, proposal } = await loadExpense(c, eid);
    const request = await prepareProposal(readerFor(c.org.chain), { treasury: treasuryOf(c.org), expense, ledger: await loadLedger(c), hasProposal: !!proposal, declared: declaredTeamOf(c.org) });
    return NextResponse.json({ request });
  } catch (e) {
    return errorResponse(e);
  }
}
