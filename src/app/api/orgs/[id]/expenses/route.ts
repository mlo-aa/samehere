import { NextResponse } from "next/server";
import { z } from "zod";
import { compareAmounts, isDateNotFuture, receiptFieldsSchema } from "@/domain/receiptFields";
import { ReceiptFileError, receiptObjectPath, validateReceiptMeta } from "@/domain/receiptFile";
import { getOrgContext } from "@/server/context";
import { errorResponse } from "@/server/http";
import { isValidPayoutAddress } from "@/chain/payoutAddress";
import { convertUnits, isAssetCurrency } from "@/domain/fx";

const Body = z.object({
  fundId: z.string().uuid(),
  concept: z.string().trim().min(1, "Say what this is for").max(200),
  amountUnits: z.string().regex(/^[1-9][0-9]*$/, "Amount must be greater than zero"),
  payoutAddress: z.string().trim().min(1).max(64),
  // Only when the receipt is in another currency: the rate the requester used to turn it into the asset (editable in the form).
  fx: z.object({ rate: z.string().max(30), source: z.string().max(60), date: z.string().max(10) }).optional(),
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

    const { supabase, member, org } = await getOrgContext(id);
    // Valid FOR THIS ORGANIZATION'S NETWORK: a Stellar G... address is checked against the organization's network.
    if (!(await isValidPayoutAddress(org.chain, b.payoutAddress))) return NextResponse.json({ error: "The payout wallet address is not valid" }, { status: 422 });
    if (member.role === "lector") return NextResponse.json({ error: "Your role cannot request spending" }, { status: 403 });

    // Compared in the asset: a receipt in another currency is converted with the rate the requester used; without a rate nothing can be compared.
    const same = isAssetCurrency(b.receipt.fields.currency, org.asset.code);
    const converted = same ? BigInt(b.receipt.fields.amountUnits) : b.fx ? convertUnits(BigInt(b.receipt.fields.amountUnits), b.fx.rate) : null;
    if (!same && b.fx && converted === null) return NextResponse.json({ error: "The exchange rate is not valid" }, { status: 422 });
    const comparison = converted === null ? null : compareAmounts(b.amountUnits, converted.toString());
    const { data, error } = await supabase.from("expenses").insert({
      org_id: id, fund_id: b.fundId, requester_id: member.id, concept: b.concept, amount_units: b.amountUnits, payout_address: b.payoutAddress,
      category: b.receipt.fields.category,
      // What the requester typed from the receipt. It is a claim by the requester, and it is stored as such.
      ai_extraction: { source: "manual", ...b.receipt.fields, ...(b.fx && !same ? { fx: b.fx } : {}), ...(comparison ? { amount_matches_request: comparison.matches } : {}) },
    }).select("id").single();
    if (error || !data) return NextResponse.json({ error: "Could not create the request. Check the fund and your role." }, { status: 400 });
    return NextResponse.json({ expenseId: data.id, path: receiptObjectPath(id, data.id, b.receipt.fileName), amountMatches: comparison?.matches ?? null }, { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}
