import { NextResponse } from "next/server";
import { getAdminContext, loadExpense, loadLedger, treasuryOf } from "@/server/context";
import { errorResponse, solanaReader } from "@/server/http";
import { prepareProposal } from "@/server/proposals";

// Step 1 of proposing a payment: an administrator (re-checked against the multisig on-chain) asks what to sign.
// Refuses when the fund or the treasury would end up with negative free money.
export async function POST(_req: Request, ctx: RouteContext<"/api/orgs/[id]/expenses/[eid]/propose/prepare">) {
  try {
    const { id, eid } = await ctx.params;
    const c = await getAdminContext(id);
    const { expense, proposal } = await loadExpense(c, eid);
    const request = await prepareProposal(solanaReader(), { treasury: treasuryOf(c.org), expense, ledger: await loadLedger(c), hasProposal: !!proposal });
    return NextResponse.json({ request });
  } catch (e) {
    return errorResponse(e);
  }
}
