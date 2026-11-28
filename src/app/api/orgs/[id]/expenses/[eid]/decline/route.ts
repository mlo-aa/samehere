import { NextResponse } from "next/server";
import { getAdminContext, loadExpense } from "@/server/context";
import { errorResponse } from "@/server/http";

// An administrator declines a request that has no proposal yet. After a proposal exists, the vote happens on the chain.
export async function POST(_req: Request, ctx: RouteContext<"/api/orgs/[id]/expenses/[eid]/decline">) {
  try {
    const { id, eid } = await ctx.params;
    const c = await getAdminContext(id);
    const { expense } = await loadExpense(c, eid);
    if (expense.status !== "solicitado") return NextResponse.json({ error: "Only a pending request can be declined here" }, { status: 409 });
    const { data, error } = await c.supabase.from("expenses").update({ status: "rechazado" }).eq("id", eid).eq("status", "solicitado").select("id").maybeSingle();
    if (error || !data) return NextResponse.json({ error: "Could not decline the request" }, { status: 409 });
    await c.supabase.from("events").insert({ org_id: id, actor: c.member.id, type: "expense.declined", payload: { expense_id: eid } });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
