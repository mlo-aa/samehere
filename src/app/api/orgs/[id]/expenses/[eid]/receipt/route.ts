import { NextResponse } from "next/server";
import { z } from "zod";
import { getReceiptReader } from "@/ai/receiptReader";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { getOrgContext } from "@/server/context";
import { errorResponse } from "@/server/http";
import { ReceiptError, finalizeReceipt } from "@/server/receipts";

const Body = z.object({ path: z.string().min(1).max(400) });

// Step 2: the file is already in the private bucket. The SERVER reads it back, checks its real type and size,
// computes the SHA-256 and records it. Only the server can write the hash (database trigger).
export async function POST(request: Request, ctx: RouteContext<"/api/orgs/[id]/expenses/[eid]/receipt">) {
  try {
    const { id, eid } = await ctx.params;
    const parsed = Body.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    const { supabase, member } = await getOrgContext(id);
    const admin = createSupabaseAdmin();
    if (!admin) return NextResponse.json({ error: "Server is not configured" }, { status: 503 });

    const { data: exp } = await supabase.from("expenses").select("id, requester_id, status, receipt_sha256").eq("id", eid).eq("org_id", id).maybeSingle();
    if (!exp) return NextResponse.json({ error: "Request not found" }, { status: 404 });
    if (member.role !== "admin" && exp.requester_id !== member.id) return NextResponse.json({ error: "Only the requester or an administrator can attach a receipt" }, { status: 403 });
    if (exp.status !== "solicitado") return NextResponse.json({ error: "This request is no longer pending" }, { status: 409 });

    const result = await finalizeReceipt({
      // Read with the USER's session: storage RLS decides whether this user may see the object.
      download: async (path) => {
        const { data, error } = await supabase.storage.from("receipts").download(path);
        return error || !data ? null : new Uint8Array(await data.arrayBuffer());
      },
      remove: async (path) => { await admin.storage.from("receipts").remove([path]); },
      save: async (expenseId, r) => {
        const { error } = await admin.from("expenses").update({ receipt_path: r.path, receipt_sha256: r.sha256, ai_status: r.aiStatus }).eq("id", expenseId).eq("org_id", id);
        if (error) throw new Error(error.message);
      },
    }, getReceiptReader(), { orgId: id, expenseId: eid, path: parsed.data.path, alreadyHasReceipt: !!exp.receipt_sha256 });

    await supabase.from("events").insert({ org_id: id, actor: member.id, type: "receipt.attached", payload: { expense_id: eid, sha256: result.sha256, mime: result.mime } });
    return NextResponse.json({ sha256: result.sha256, mime: result.mime, aiStatus: result.aiStatus });
  } catch (e) {
    if (e instanceof ReceiptError) return NextResponse.json({ error: e.message, code: e.code }, { status: e.status });
    return errorResponse(e);
  }
}
