import { NextResponse } from "next/server";
import { z } from "zod";
import { getAdminContext } from "@/server/context";
import { errorResponse } from "@/server/http";

const Body = z.object({ name: z.string().trim().min(1).max(80), description: z.string().trim().max(300).optional() });

export async function POST(request: Request, ctx: RouteContext<"/api/orgs/[id]/funds">) {
  try {
    const { id } = await ctx.params;
    const parsed = Body.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "Give the fund a name" }, { status: 400 });
    const { supabase, user } = await getAdminContext(id); // re-checks the admin against the multisig on-chain
    const { data, error } = await supabase.from("funds").insert({ org_id: id, name: parsed.data.name, description: parsed.data.description || null }).select("id").single();
    if (error || !data) return NextResponse.json({ error: "Could not create the fund" }, { status: 400 });
    await supabase.from("events").insert({ org_id: id, actor: user.id, type: "fund.created", payload: { fund_id: data.id, name: parsed.data.name } });
    return NextResponse.json({ id: data.id }, { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}
