import { NextResponse } from "next/server";
import { getOrgContext } from "@/server/context";
import { errorResponse } from "@/server/http";
import { saveMetrics } from "@/server/publicProfile";

// Replaces the fund's impact metrics ({value, label}, at most 6). Admins only.
export async function PUT(request: Request, ctx: RouteContext<"/api/orgs/[id]/funds/[fundId]/metrics">) {
  try {
    const { id, fundId } = await ctx.params;
    const body = (await request.json().catch(() => null)) as { metrics?: unknown } | null;
    if (!body) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    return NextResponse.json(await saveMetrics(await getOrgContext(id), fundId, body.metrics));
  } catch (e) { return errorResponse(e); }
}
