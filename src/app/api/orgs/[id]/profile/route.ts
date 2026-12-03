import { NextResponse } from "next/server";
import { getOrgContext } from "@/server/context";
import { errorResponse } from "@/server/http";
import { saveProfile } from "@/server/orgProfile";

// Name and description of the community (admins only).
export async function PATCH(request: Request, ctx: RouteContext<"/api/orgs/[id]/profile">) {
  try {
    const { id } = await ctx.params;
    const body = (await request.json().catch(() => null)) as { name?: unknown; description?: unknown; links?: unknown } | null;
    if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    return NextResponse.json(await saveProfile(await getOrgContext(id), body));
  } catch (e) { return errorResponse(e); }
}
