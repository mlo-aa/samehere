import { NextResponse } from "next/server";
import { LOGO_MAX_BYTES } from "@/domain/orgProfile";
import { getOrgContext } from "@/server/context";
import { errorResponse } from "@/server/http";
import { LogoError } from "@/server/logoImage";
import { removeLogo, saveLogo } from "@/server/orgProfile";

const OVERHEAD = 64 * 1024; // multipart framing around the file

// Upload (multipart field "file"): validated by content, cropped square, resized to 512 px and stored as PNG. Admins only.
export async function POST(request: Request, ctx: RouteContext<"/api/orgs/[id]/logo">) {
  try {
    const { id } = await ctx.params;
    const length = Number(request.headers.get("content-length") ?? "0");
    if (length > LOGO_MAX_BYTES + OVERHEAD) return NextResponse.json({ error: "The image is too big. The maximum is 1 MB." }, { status: 413 });
    const org = await getOrgContext(id); // 401/404 before reading the body
    const form = await request.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof File)) return NextResponse.json({ error: "Choose an image." }, { status: 400 });
    if (file.size > LOGO_MAX_BYTES) return NextResponse.json({ error: "The image is too big. The maximum is 1 MB." }, { status: 413 });
    return NextResponse.json(await saveLogo(org, new Uint8Array(await file.arrayBuffer())));
  } catch (e) {
    if (e instanceof LogoError) return NextResponse.json({ error: e.message }, { status: e.status });
    return errorResponse(e);
  }
}

export async function DELETE(_request: Request, ctx: RouteContext<"/api/orgs/[id]/logo">) {
  try {
    const { id } = await ctx.params;
    await removeLogo(await getOrgContext(id));
    return NextResponse.json({ ok: true });
  } catch (e) { return errorResponse(e); }
}
