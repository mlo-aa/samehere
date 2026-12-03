import { NextResponse } from "next/server";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { getOrgContext, treasuryOf } from "@/server/context";
import { errorResponse, readerFor } from "@/server/http";
import { SingleFlight } from "@/server/singleFlight";
import { supabaseIncomeStore, syncIncomes, type IncomesTable, type SyncResult } from "@/server/syncIncomes";

// One scan per organization at a time, and a result younger than 4 s is reused: many open screens polling
// every ~10 s cost one RPC scan, not one each.
const flight = new SingleFlight<SyncResult>(4000);

// Any member may trigger a sync: it only reads the chain and stores what the chain says.
export async function POST(_request: Request, ctx: RouteContext<"/api/orgs/[id]/sync">) {
  try {
    const { id } = await ctx.params;
    const { org } = await getOrgContext(id);
    const admin = createSupabaseAdmin();
    if (!admin) return NextResponse.json({ error: "Server is not configured" }, { status: 503 });
    const store = supabaseIncomeStore(admin as unknown as IncomesTable);
    const { value, cached } = await flight.run(id, () => syncIncomes(readerFor(org.chain), store, { id, treasury: treasuryOf(org) }));
    return NextResponse.json({ ...value, cached, at: new Date().toISOString() });
  } catch (e) {
    return errorResponse(e);
  }
}
