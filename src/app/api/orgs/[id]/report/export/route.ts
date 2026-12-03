import { NextResponse } from "next/server";
import { buildCsv, parseRange, type ExportLabels } from "@/domain/exportReport";
import { getT } from "@/i18n/server";
import { fetchAllRows } from "@/lib/paginate";
import { getAdminContext, treasuryOf, type OrgContext } from "@/server/context";
import { buildExportRows, depositsIn, type RawExpense } from "@/server/exportData";
import { errorResponse, readerFor } from "@/server/http";
import { buildPdf } from "@/server/pdfReport";

// The logo for the PDF header, read with the admin's own session. Any problem just means "no logo": the PDF falls back to the initials.
async function logoBytes(c: OrgContext): Promise<Uint8Array | null> {
  if (!c.org.logo_path) return null;
  try {
    const { data } = await c.supabase.storage.from("org-logos").download(c.org.logo_path);
    return data ? new Uint8Array(await data.arrayBuffer()) : null;
  } catch { return null; }
}

const NETWORK = { solana: "Solana devnet", stellar: "Stellar testnet" } as const;
const SELECT = "id, concept, amount_units, status, category, created_at, receipt_path, requester:members!requester_id(display_name), proposals(execute_signature, verified_at)";

// CSV or PDF of the organization's requests in a date range. Administrators only (re-checked against the chain by getAdminContext).
// The "receipt" column links to the request page, which hands the file out only to people who are allowed to see it today.
export async function GET(request: Request, ctx: RouteContext<"/api/orgs/[id]/report/export">) {
  try {
    const { id } = await ctx.params;
    const c = await getAdminContext(id);
    const url = new URL(request.url);
    const format = url.searchParams.get("format") === "pdf" ? "pdf" : "csv";
    const range = parseRange(url.searchParams.get("from"), url.searchParams.get("to"), new Date());
    // a form navigation: go back to the dashboard with the reason instead of showing raw JSON
    if ("error" in range) return NextResponse.redirect(new URL(`/orgs/${id}/dashboard?exportError=${encodeURIComponent(range.error)}`, request.url));

    const reader = readerFor(c.org.chain);
    const from = range.fromDate.toISOString(), to = range.toExclusive.toISOString();
    const [created, paid, incomes] = await Promise.all([
      fetchAllRows((a, b) => c.supabase.from("expenses").select(SELECT).eq("org_id", id).gte("created_at", from).lt("created_at", to).order("id").range(a, b)),
      // requests created earlier but PAID inside the range
      fetchAllRows((a, b) => c.supabase.from("expenses").select(`${SELECT.replace("proposals(", "proposals!inner(")}`).eq("org_id", id).eq("status", "pagado").gte("proposals.verified_at", from).lt("proposals.verified_at", to).order("id").range(a, b)),
      fetchAllRows((a, b) => c.supabase.from("incomes").select("amount_units, block_time, detected_at").eq("org_id", id).gte("detected_at", from).order("id").range(a, b)),
    ]);
    const rows = buildExportRows([...created, ...paid] as unknown as RawExpense[], range, { origin: url.origin, orgId: id, explorerTx: (s) => reader.explorerUrl("tx", s) });

    const t = await getT();
    const L: ExportLabels = {
      organization: t("Organization"), network: t("Network"), treasury: t("Treasury address"), asset: t("Asset"), period: t("Period"), generated: t("Generated"), deposits: t("Deposits in the period"),
      totalRequests: t("Requests"), totalRequested: t("Total requested"), totalPaid: t("Total paid"), totalPending: t("Total pending"), totalRejected: t("Total rejected"),
      date: t("Date"), requester: t("Requester"), category: t("Category"), description: t("Description"), amount: t("Amount"), status: t("Status"), receipt: t("Receipt"), transaction: t("Transaction"),
      statuses: { solicitado: t("Requested"), propuesto: t("Awaiting approvals"), aprobado: t("Approved · ready to pay"), pagado: t("Paid · verified on-chain"), rechazado: t("Rejected") },
    };
    const header = {
      orgName: c.org.name, network: NETWORK[c.org.chain], treasuryAddress: treasuryOf(c.org).treasuryAddress, assetCode: c.org.asset.code, decimals: c.org.asset.decimals,
      from: range.from, to: range.to, generatedAt: new Date().toISOString(), depositsUnits: depositsIn(incomes, range).toString(),
      description: c.org.description ?? null,
      logoPng: format === "pdf" ? await logoBytes(c) : null,
    };
    const slug = c.org.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "organization";
    const name = `samehere-${slug}-${range.from}_${range.to}.${format}`;
    const headers = { "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "no-store" };
    if (format === "pdf") return new NextResponse(Buffer.from(await buildPdf(header, rows, L)), { headers: { ...headers, "Content-Type": "application/pdf" } });
    return new NextResponse(buildCsv(header, rows, L), { headers: { ...headers, "Content-Type": "text/csv; charset=utf-8" } });
  } catch (e) {
    return errorResponse(e);
  }
}
