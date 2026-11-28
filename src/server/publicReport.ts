// The public fund report. It is built from an explicit allowlist of fields: the queries below never even ask the
// database for concepts, providers, requester names, receipt files or payout addresses, so they cannot leak.
import { buildFundReport } from "@/domain/report";
import type { ExpenseStatus } from "@/domain/expense";
import type { SummaryFigures } from "@/domain/reportText";

export interface PublicSource {
  getFund(fundId: string): Promise<{ id: string; name: string; orgId: string; publicReport: boolean } | null>;
  getOrg(orgId: string): Promise<{ name: string; asset: { code: string; decimals: number } } | null>;
  incomes(fundId: string): Promise<{ id: string; amountUnits: string; signature: string; blockTime: string | null }[]>;
  expenses(fundId: string): Promise<{ id: string; amountUnits: string; status: ExpenseStatus; category: string | null; receiptSha256: string | null }[]>;
  payments(fundId: string): Promise<{ expenseId: string; signature: string; verifiedAt: string }[]>;
}

export interface PublicReport {
  fundName: string;
  orgName: string;
  asset: { code: string; decimals: number };
  network: "devnet";
  totals: { incomeUnits: string; paidUnits: string; pendingUnits: string; balanceUnits: string; freeUnits: string };
  categories: { category: string; paidUnits: string; pendingUnits: string }[];
  payments: { amountUnits: string; category: string; signature: string; explorerUrl: string; receiptSha256: string | null; verifiedAt: string }[];
  incomes: { amountUnits: string; signature: string; explorerUrl: string; blockTime: string | null }[];
}

/** Null for a fund that does not exist AND for one that is not public: the two cases look the same from outside. */
export async function loadPublicReport(src: PublicSource, fundId: string, explorerTx: (signature: string) => string, opts: { ignorePublicFlag?: boolean } = {}): Promise<PublicReport | null> {
  const fund = await src.getFund(fundId);
  // ignorePublicFlag is only for the members-only page, whose source runs under the member's own RLS session.
  if (!fund || (!fund.publicReport && !opts.ignorePublicFlag)) return null;
  const org = await src.getOrg(fund.orgId);
  if (!org) return null;
  const [incomes, expenses, payments] = await Promise.all([src.incomes(fund.id), src.expenses(fund.id), src.payments(fund.id)]);

  const report = buildFundReport({
    fundId: fund.id,
    incomes: incomes.map((i) => ({ id: i.id, fundId: fund.id, amountUnits: i.amountUnits, chainSignature: i.signature })),
    expenses: expenses.map((e) => ({ id: e.id, fundId: fund.id, concept: "", amountUnits: e.amountUnits, status: e.status, category: e.category, receiptSha256: e.receiptSha256 })),
    payments: payments.map((p) => ({ expenseId: p.expenseId, signature: p.signature, verifiedAt: p.verifiedAt })),
  });

  // Field by field: nothing is copied wholesale from a database row or from the report.
  return {
    fundName: fund.name,
    orgName: org.name,
    asset: { code: org.asset.code, decimals: org.asset.decimals },
    network: "devnet",
    totals: { incomeUnits: report.totalIncomeUnits, paidUnits: report.paidUnits, pendingUnits: report.pendingUnits, balanceUnits: report.balanceUnits, freeUnits: report.freeUnits },
    categories: report.expensesByCategory.map((c) => ({ category: c.category, paidUnits: c.paidUnits, pendingUnits: c.pendingUnits })),
    payments: report.payments.map((p) => ({ amountUnits: p.amountUnits, category: p.category, signature: p.signature, explorerUrl: explorerTx(p.signature), receiptSha256: p.receiptSha256, verifiedAt: p.verifiedAt })),
    incomes: incomes.map((i) => ({ amountUnits: i.amountUnits, signature: i.signature, explorerUrl: explorerTx(i.signature), blockTime: i.blockTime })),
  };
}

/** The only numbers a summarizer sees. */
export const publicFigures = (r: PublicReport): SummaryFigures => ({
  assetCode: r.asset.code, decimals: r.asset.decimals, incomeUnits: r.totals.incomeUnits, paidUnits: r.totals.paidUnits, pendingUnits: r.totals.pendingUnits,
  balanceUnits: r.totals.balanceUnits, freeUnits: r.totals.freeUnits, paymentCount: r.payments.length, categories: r.categories,
});

/** Minimal shape of the Supabase client used here (service role, server only). */
interface Q { eq(c: string, v: string): Q; in(c: string, v: string[]): Q; not(c: string, op: string, v: null): Q; maybeSingle(): PromiseLike<{ data: Record<string, unknown> | null; error: { message: string } | null }>; then: PromiseLike<{ data: Record<string, unknown>[] | null; error: { message: string } | null }>["then"] }
export interface PublicDb { from(table: string): { select(cols: string): Q } }

export function supabasePublicSource(db: PublicDb): PublicSource {
  const rows = async (q: Q) => { const { data, error } = await q; if (error) throw new Error(error.message); return data ?? []; };
  const one = async (q: Q) => { const { data, error } = await q.maybeSingle(); if (error) throw new Error(error.message); return data; };
  return {
    async getFund(id) {
      const f = await one(db.from("funds").select("id, name, org_id, public_report").eq("id", id));
      return f ? { id: f.id as string, name: f.name as string, orgId: f.org_id as string, publicReport: f.public_report === true } : null;
    },
    async getOrg(id) {
      const o = await one(db.from("organizations").select("name, asset").eq("id", id));
      const a = o?.asset as { code?: string; decimals?: number } | undefined;
      return o && a?.code && typeof a.decimals === "number" ? { name: o.name as string, asset: { code: a.code, decimals: a.decimals } } : null;
    },
    async incomes(fundId) {
      return (await rows(db.from("incomes").select("id, amount_units, chain_signature, block_time").eq("fund_id", fundId)))
        .map((r) => ({ id: r.id as string, amountUnits: r.amount_units as string, signature: r.chain_signature as string, blockTime: (r.block_time as string | null) ?? null }));
    },
    async expenses(fundId) {
      return (await rows(db.from("expenses").select("id, amount_units, status, category, receipt_sha256").eq("fund_id", fundId)))
        .map((r) => ({ id: r.id as string, amountUnits: r.amount_units as string, status: r.status as ExpenseStatus, category: (r.category as string | null) ?? null, receiptSha256: (r.receipt_sha256 as string | null) ?? null }));
    },
    async payments(fundId) {
      const ids = (await rows(db.from("expenses").select("id").eq("fund_id", fundId).eq("status", "pagado"))).map((r) => r.id as string);
      if (!ids.length) return [];
      return (await rows(db.from("proposals").select("expense_id, execute_signature, verified_at").in("expense_id", ids).not("execute_signature", "is", null)))
        .map((r) => ({ expenseId: r.expense_id as string, signature: r.execute_signature as string, verifiedAt: r.verified_at as string }));
    },
  };
}
