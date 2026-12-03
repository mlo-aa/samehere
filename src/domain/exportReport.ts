// The exportable report (CSV and PDF share this data). Pure TS: amounts are BigInt-safe text, formatting comes from domain/money.
import type { ExpenseStatus } from "./expense";
import { formatUnits } from "./money";

export interface ExportRow {
  date: string;                 // YYYY-MM-DD: the payment date when Paid, otherwise the request date
  requester: string;
  category: string | null;
  description: string;
  amountUnits: string;
  status: ExpenseStatus;
  receiptUrl: string | null;    // the request page: it hands out the receipt only to people who may see it
  txUrl: string | null;         // explorer link of the verified payment
}
export interface ExportHeader {
  orgName: string; network: string; treasuryAddress: string; assetCode: string; decimals: number;
  from: string; to: string; generatedAt: string; depositsUnits: string;
  /** The community's optional profile: its description goes in the CSV and PDF header; the logo (PNG bytes) only in the PDF. */
  description?: string | null; logoPng?: Uint8Array | null;
}
export interface ExportTotals { count: number; requested: bigint; paid: bigint; pending: bigint; rejected: bigint }
export interface ExportLabels {
  organization: string; network: string; treasury: string; asset: string; period: string; generated: string; deposits: string;
  totalRequests: string; totalRequested: string; totalPaid: string; totalPending: string; totalRejected: string;
  date: string; requester: string; category: string; description: string; amount: string; status: string; receipt: string; transaction: string;
  statuses: Record<ExpenseStatus, string>;
}

export function totalsOf(rows: readonly ExportRow[]): ExportTotals {
  const t: ExportTotals = { count: rows.length, requested: 0n, paid: 0n, pending: 0n, rejected: 0n };
  for (const r of rows) {
    const a = BigInt(r.amountUnits);
    t.requested += a;
    if (r.status === "pagado") t.paid += a;
    else if (r.status === "rechazado") t.rejected += a;
    else t.pending += a;
  }
  return t;
}

/**
 * One CSV cell. Quotes when needed (comma, quote, newline) and defuses spreadsheet formulas: a request's description is typed by a
 * person, and a cell that starts with = + - @ (or a tab/CR) would run as a formula when an admin opens the file in Excel or Sheets.
 */
export function csvCell(value: string | number | null | undefined): string {
  let s = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
const line = (cells: (string | number | null | undefined)[]) => cells.map(csvCell).join(",");

export function buildCsv(h: ExportHeader, rows: readonly ExportRow[], L: ExportLabels): string {
  const money = (u: bigint | string) => formatUnits(u, h.decimals);
  const t = totalsOf(rows);
  const out: string[] = [
    line([L.organization, h.orgName]), ...(h.description ? [line([L.description, h.description])] : []), line([L.network, h.network]), line([L.treasury, h.treasuryAddress]), line([L.asset, h.assetCode]),
    line([L.period, `${h.from} / ${h.to}`]), line([L.generated, h.generatedAt]), line([L.deposits, money(h.depositsUnits)]),
    line([L.totalRequests, t.count]), line([L.totalRequested, money(t.requested)]), line([L.totalPaid, money(t.paid)]),
    line([L.totalPending, money(t.pending)]), line([L.totalRejected, money(t.rejected)]),
    "",
    line([L.date, L.requester, L.category, L.description, `${L.amount} (${h.assetCode})`, L.status, L.receipt, L.transaction]),
    ...rows.map((r) => line([r.date, r.requester, r.category ?? "", r.description, money(r.amountUnits), L.statuses[r.status], r.receiptUrl ?? "", r.txUrl ?? ""])),
  ];
  return `﻿${out.join("\r\n")}\r\n`; // BOM so Excel reads the accents as UTF-8
}

/** Validates the `from`/`to` query of an export: real dates, in order, at most one year. */
export function parseRange(from: string | null, to: string | null, now: Date): { from: string; to: string; fromDate: Date; toExclusive: Date } | { error: string } {
  const ok = (s: string | null): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s);
  if (!ok(from) || !ok(to)) return { error: "Choose a valid start and end date." };
  const fromDate = new Date(`${from}T00:00:00Z`);
  const toExclusive = new Date(new Date(`${to}T00:00:00Z`).getTime() + 86_400_000);
  if (toExclusive <= fromDate) return { error: "The end date must be on or after the start date." };
  if (toExclusive.getTime() - fromDate.getTime() > 366 * 86_400_000) return { error: "The range can be at most one year." };
  if (fromDate.getTime() > now.getTime() + 86_400_000) return { error: "The start date is in the future." };
  return { from, to, fromDate, toExclusive };
}
