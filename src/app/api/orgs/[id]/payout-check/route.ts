import { NextResponse } from "next/server";
import { stellarPayoutStatus, payoutReaderFor } from "@/chain/stellar/payout";
import { isValidPayoutAddress, type PayoutStatus } from "@/chain/payoutAddress";
import { STELLAR_RPC_URL } from "@/lib/supabase/env";
import { getOrgContext } from "@/server/context";
import { errorResponse } from "@/server/http";

// For the "New spending request" form: is the address valid for THIS organization's network, and can it receive the asset?
// The first answer decides; the second is only a warning (a new account or a missing trustline is not an invalid address).
export async function GET(request: Request, ctx: RouteContext<"/api/orgs/[id]/payout-check">) {
  try {
    const { id } = await ctx.params;
    const { org } = await getOrgContext(id);
    const address = (new URL(request.url).searchParams.get("address") ?? "").trim().slice(0, 100);
    const valid = await isValidPayoutAddress(org.chain, address);
    let status: PayoutStatus = "ok";
    if (valid && org.chain === "stellar") status = await stellarPayoutStatus(address, org.asset.id, payoutReaderFor(STELLAR_RPC_URL));
    return NextResponse.json({ valid, status });
  } catch (e) {
    return errorResponse(e);
  }
}
