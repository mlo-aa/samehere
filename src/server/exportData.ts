// Turns database rows into the export rows. Pure: the route does the reading, this decides dates, filtering, links and order.
import type { ExpenseStatus } from "@/domain/expense";
import type { ExportRow } from "@/domain/exportReport";

export interface RawExpense {
  id: string; concept: string; amount_units: string; status: ExpenseStatus; category: string | null; created_at: string; receipt_path: string | null;
  requester: { display_name: string } | { display_name: string }[] | null;
  proposals: { execute_signature: string | null; verified_at: string | null } | { execute_signature: string | null; verified_at: string | null }[] | null;
}
const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));
const day = (iso: string) => iso.slice(0, 10);

/**
 * `date` is when the money moved (verified payment) for Paid requests and the request date for the rest. Only rows whose date falls in
 * [fromDate, toExclusive) are kept, oldest first. The receipt link is the request's own page (it serves the file only to people who
 * may see it); the transaction link exists only for verified payments.
 */
export function buildExportRows(
  raw: readonly RawExpense[], range: { fromDate: Date; toExclusive: Date }, links: { origin: string; orgId: string; explorerTx: (sig: string) => string },
): ExportRow[] {
  const seen = new Set<string>();
  const rows: (ExportRow & { at: number; id: string })[] = [];
  for (const e of raw) {
    if (seen.has(e.id)) continue; // the same request can arrive from both queries
    seen.add(e.id);
    const p = one(e.proposals);
    const paid = e.status === "pagado" && p?.verified_at;
    const at = new Date(paid ? p!.verified_at! : e.created_at);
    if (at < range.fromDate || at >= range.toExclusive) continue;
    rows.push({
      id: e.id, at: at.getTime(), date: day(at.toISOString()), requester: one(e.requester)?.display_name ?? "—", category: e.category, description: e.concept,
      amountUnits: e.amount_units, status: e.status,
      receiptUrl: e.receipt_path ? `${links.origin}/orgs/${links.orgId}/expenses/${e.id}` : null,
      txUrl: paid && p?.execute_signature ? links.explorerTx(p.execute_signature) : null,
    });
  }
  return rows.sort((a, b) => a.at - b.at || a.id.localeCompare(b.id)).map((r) => ({ date: r.date, requester: r.requester, category: r.category, description: r.description, amountUnits: r.amountUnits, status: r.status, receiptUrl: r.receiptUrl, txUrl: r.txUrl }));
}

/** Sum of deposits whose effective date is inside the range. */
export function depositsIn(incomes: readonly { amount_units: string; block_time: string | null; detected_at: string }[], range: { fromDate: Date; toExclusive: Date }): bigint {
  let sum = 0n;
  for (const i of incomes) { const at = new Date(i.block_time ?? i.detected_at); if (at >= range.fromDate && at < range.toExclusive) sum += BigInt(i.amount_units); }
  return sum;
}
