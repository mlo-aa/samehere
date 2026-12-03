import { NextResponse } from "next/server";
import { getOrgContext } from "@/server/context";
import { errorResponse } from "@/server/http";
import { savePublicPage } from "@/server/orgProfile";

// Turn the community's public transparency page on or off (admins only).
export async function PATCH(request: Request, ctx: RouteContext<"/api/orgs/[id]/public-page">) {
  try {
    const { id } = await ctx.params;
    const body = (await request.json().catch(() => null)) as { enabled?: unknown } | null;
    if (!body || typeof body.enabled !== "boolean") return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    return NextResponse.json(await savePublicPage(await getOrgContext(id), body.enabled));
  } catch (e) { return errorResponse(e); }
}
