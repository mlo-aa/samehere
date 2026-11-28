import { NextResponse } from "next/server";
import { z } from "zod";
import { compareAmounts, isDateNotFuture, receiptFieldsSchema } from "@/domain/receiptFields";
import { ReceiptFileError, receiptObjectPath, validateReceiptMeta } from "@/domain/receiptFile";
import { getOrgContext } from "@/server/context";
import { errorResponse, solanaReader } from "@/server/http";

const Body = z.object({
  fundId: z.string().uuid(),
  concept: z.string().trim().min(1, "Say what this is for").max(200),
  amountUnits: z.string().regex(/^[1-9][0-9]*$/, "Amount must be greater than zero"),
  payoutAddress: z.string().trim().min(1).max(64),
  receipt: z.object({
    fileName: z.string().min(1).max(200), fileType: z.string().max(100), fileSize: z.number().int(),
    fields: receiptFieldsSchema,
  }),
});

// Step 1 of a spending request: validates everything and creates the request. The file itself goes straight
// from the browser to the private bucket (with the user's session); step 2 (/receipt) then has the server verify it.
export async function POST(request: Request, ctx: RouteContext<"/api/orgs/[id]/expenses">) {
  try {
    const { id } = await ctx.params;
    const parsed = Body.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid request" }, { status: 400 });
    const b = parsed.data;
    try {
      validateReceiptMeta({ name: b.receipt.fileName, type: b.receipt.fileType, size: b.receipt.fileSize });
    } catch (e) {
      if (e instanceof ReceiptFileError) return NextResponse.json({ error: e.message, code: e.code }, { status: 422 });
      throw e;
    }
    if (!isDateNotFuture(b.receipt.fields.date)) return NextResponse.json({ error: "The receipt date is in the future" }, { status: 422 });
    if (!solanaReader().validateAddress(b.payoutAddress)) return NextResponse.json({ error: "The payout wallet address is not valid" }, { status: 422 });

    const { supabase, member } = await getOrgContext(id);
    if (member.role === "lector") return NextResponse.json({ error: "Your role cannot request spending" }, { status: 403 });

    const comparison = compareAmounts(b.amountUnits, b.receipt.fields.amountUnits);
    const { data, error } = await supabase.from("expenses").insert({
      org_id: id, fund_id: b.fundId, requester_id: member.id, concept: b.concept, amount_units: b.amountUnits, payout_address: b.payoutAddress,
      category: b.receipt.fields.category,
      // What the requester typed from the receipt. It is a claim by the requester, and it is stored as such.
      ai_extraction: { source: "manual", ...b.receipt.fields, amount_matches_request: comparison.matches },
    }).select("id").single();
    if (error || !data) return NextResponse.json({ error: "Could not create the request. Check the fund and your role." }, { status: 400 });
    return NextResponse.json({ expenseId: data.id, path: receiptObjectPath(id, data.id, b.receipt.fileName), amountMatches: comparison.matches }, { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}
