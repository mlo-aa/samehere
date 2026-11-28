import { NextResponse } from "next/server";
import { getReceiptReader } from "@/ai/receiptReader";
import { getOrgContext } from "@/server/context";
import { errorResponse } from "@/server/http";
import { RATE_LIMITED, readReceiptForForm, receiptReadLimiter } from "@/server/receiptRead";

export const maxDuration = 40; // the reader gives up after 25 s; the form never waits for it to continue

// Suggests the receipt fields for the "new request" form. Stateless: nothing is saved. Only admins and requesters may use it.
export async function POST(request: Request, ctx: RouteContext<"/api/orgs/[id]/receipts/read">) {
  try {
    const { id } = await ctx.params;
    const { org, member, user } = await getOrgContext(id);
    if (member.role !== "admin" && member.role !== "solicitante") return NextResponse.json({ error: "Only requesters and administrators can attach receipts" }, { status: 403 });
    if (!receiptReadLimiter.take(user.id)) return NextResponse.json(RATE_LIMITED); // over the limit: no call to Anthropic
    const form = await request.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof File)) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    const result = await readReceiptForForm(getReceiptReader(), new Uint8Array(await file.arrayBuffer()), org.asset.decimals);
    return NextResponse.json(result);
  } catch (e) {
    return errorResponse(e);
  }
}
