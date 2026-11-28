import { NextResponse } from "next/server";
import { z } from "zod";
import { getAdminContext } from "@/server/context";
import { errorResponse } from "@/server/http";

const Body = z.object({ fundId: z.string().uuid(), payerLabel: z.string().trim().max(80).optional() });

// Assigns a received income to a fund, optionally labelling who paid. An income is assigned once: it is never moved
// afterwards, because that could silently push a fund's obligations above its budget.
export async function POST(request: Request, ctx: RouteContext<"/api/orgs/[id]/incomes/[incomeId]/assign">) {
  try {
    const { id, incomeId } = await ctx.params;
    const parsed = Body.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "Choose a fund" }, { status: 400 });
    const { supabase, user } = await getAdminContext(id); // re-checks the admin against the multisig on-chain
    const { data, error } = await supabase.from("incomes")
      .update({ fund_id: parsed.data.fundId, payer_label: parsed.data.payerLabel || null }) // the label is optional
      .eq("id", incomeId).eq("org_id", id).is("fund_id", null)
      .select("id, amount_units").maybeSingle();
    if (error) return NextResponse.json({ error: "Could not assign the income (is the fund in this organization?)" }, { status: 400 });
    if (!data) return NextResponse.json({ error: "That income does not exist or is already assigned" }, { status: 409 });
    await supabase.from("events").insert({ org_id: id, actor: user.id, type: "income.assigned", payload: { income_id: incomeId, fund_id: parsed.data.fundId, payer: parsed.data.payerLabel || null, amount_units: data.amount_units } });
    return NextResponse.json({ id: data.id });
  } catch (e) {
    return errorResponse(e);
  }
}
