import { NextResponse } from "next/server";
import { z } from "zod";
import { getAdminContext } from "@/server/context";
import { errorResponse } from "@/server/http";

const Body = z.object({ publicReport: z.boolean() });

// Publishes or unpublishes a fund's report. Administrators only (re-checked against the multisig on-chain).
export async function PATCH(request: Request, ctx: RouteContext<"/api/orgs/[id]/funds/[fundId]">) {
  try {
    const { id, fundId } = await ctx.params;
    const parsed = Body.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    const c = await getAdminContext(id);
    const { data, error } = await c.supabase.from("funds").update({ public_report: parsed.data.publicReport }).eq("id", fundId).eq("org_id", id).select("id").maybeSingle();
    if (error || !data) return NextResponse.json({ error: "Fund not found" }, { status: 404 });
    await c.supabase.from("events").insert({ org_id: id, actor: c.member.id, type: parsed.data.publicReport ? "fund.published" : "fund.unpublished", payload: { fund_id: fundId } });
    return NextResponse.json({ publicReport: parsed.data.publicReport });
  } catch (e) {
    return errorResponse(e);
  }
}
