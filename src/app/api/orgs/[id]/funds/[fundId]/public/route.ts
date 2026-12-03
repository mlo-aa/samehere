import { NextResponse } from "next/server";
import { getOrgContext } from "@/server/context";
import { errorResponse } from "@/server/http";
import { setFundPublic } from "@/server/publicProfile";

// Marks a fund public (or not) on the community profile and sets its assigned amount. Admins only.
export async function PATCH(request: Request, ctx: RouteContext<"/api/orgs/[id]/funds/[fundId]/public">) {
  try {
    const { id, fundId } = await ctx.params;
    const body = (await request.json().catch(() => null)) as { publicProfile?: unknown; budget?: unknown } | null;
    if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    return NextResponse.json(await setFundPublic(await getOrgContext(id), fundId, body));
  } catch (e) { return errorResponse(e); }
}
