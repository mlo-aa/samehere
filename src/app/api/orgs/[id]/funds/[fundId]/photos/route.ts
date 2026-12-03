import { NextResponse } from "next/server";
import { PHOTO_MAX_BYTES } from "@/domain/publicProfile";
import { getOrgContext } from "@/server/context";
import { errorResponse } from "@/server/http";
import { LogoError } from "@/server/logoImage";
import { addPhoto, removePhoto } from "@/server/publicProfile";

const OVERHEAD = 64 * 1024; // multipart framing around the file
const TOO_BIG = { error: "The photo is too big. The maximum is 5 MB." };

// Upload (multipart: "file" and an optional "caption"): validated by content, re-encoded as WebP without EXIF/GPS. Admins only.
export async function POST(request: Request, ctx: RouteContext<"/api/orgs/[id]/funds/[fundId]/photos">) {
  try {
    const { id, fundId } = await ctx.params;
    if (Number(request.headers.get("content-length") ?? "0") > PHOTO_MAX_BYTES + OVERHEAD) return NextResponse.json(TOO_BIG, { status: 413 });
    const org = await getOrgContext(id);
    const form = await request.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof File)) return NextResponse.json({ error: "Choose an image." }, { status: 400 });
    if (file.size > PHOTO_MAX_BYTES) return NextResponse.json(TOO_BIG, { status: 413 });
    return NextResponse.json(await addPhoto(org, fundId, new Uint8Array(await file.arrayBuffer()), form?.get("caption")));
  } catch (e) {
    if (e instanceof LogoError) return NextResponse.json({ error: e.message }, { status: e.status });
    return errorResponse(e);
  }
}

// DELETE /photos?photo=<id>
export async function DELETE(request: Request, ctx: RouteContext<"/api/orgs/[id]/funds/[fundId]/photos">) {
  try {
    const { id, fundId } = await ctx.params;
    const photo = new URL(request.url).searchParams.get("photo") ?? "";
    if (!/^[0-9a-f-]{36}$/i.test(photo)) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    await removePhoto(await getOrgContext(id), fundId, photo);
    return NextResponse.json({ ok: true });
  } catch (e) { return errorResponse(e); }
}
