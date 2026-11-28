import type { ExpenseStatus } from "./expense";
import { isOpen } from "./expense";
import { parseUnits, toUnits } from "./money";

export interface LedgerIncome { id: string; fundId: string | null; amountUnits: string; chainSignature: string }
export interface LedgerExpense {
  id: string; fundId: string; concept: string; amountUnits: string; status: ExpenseStatus;
  category: string | null; receiptSha256: string | null;
}
/** Verified on-chain payments. Only the server verifier creates these. */
export interface LedgerPayment { expenseId: string; signature: string; verifiedAt: string }
export interface Ledger { fundId: string; incomes: LedgerIncome[]; expenses: LedgerExpense[]; payments: LedgerPayment[] }

export interface CategoryLine { category: string; paidUnits: string; pendingUnits: string }
export interface ReportPayment { expenseId: string; concept: string; category: string; amountUnits: string; signature: string; receiptSha256: string | null; verifiedAt: string }
export interface FundReport {
  fundId: string;
  totalIncomeUnits: string;
  paidUnits: string;
  pendingUnits: string;
  /** income - paid */
  balanceUnits: string;
  /** income - paid - pending (what can still be requested) */
  freeUnits: string;
  expensesByCategory: CategoryLine[];
  payments: ReportPayment[];
}

export const UNCATEGORIZED = "uncategorized";

/** Pure function: builds the fund report from the ledger. Throws if the ledger is inconsistent. */
export function buildFundReport(ledger: Ledger): FundReport {
  const incomes = ledger.incomes.filter((i) => i.fundId === ledger.fundId);
  const expenses = ledger.expenses.filter((e) => e.fundId === ledger.fundId);
  const bySig = new Map<string, LedgerPayment>();
  for (const p of ledger.payments) {
    if (bySig.has(p.expenseId)) throw new Error(`Duplicate payment for expense ${p.expenseId}`);
    bySig.set(p.expenseId, p);
  }

  const totalIncome = incomes.reduce((a, i) => a + parseUnits(i.amountUnits), 0n);
  let paid = 0n;
  let pending = 0n;
  const cats = new Map<string, { paid: bigint; pending: bigint }>();
  const payments: ReportPayment[] = [];

  for (const e of expenses) {
    const amount = parseUnits(e.amountUnits);
    const category = e.category?.trim() || UNCATEGORIZED;
    const line = cats.get(category) ?? { paid: 0n, pending: 0n };
    if (e.status === "pagado") {
      const pay = bySig.get(e.id);
      if (!pay) throw new Error(`Expense ${e.id} is paid but has no verified payment`);
      paid += amount;
      line.paid += amount;
      payments.push({
        expenseId: e.id, concept: e.concept, category, amountUnits: e.amountUnits,
        signature: pay.signature, receiptSha256: e.receiptSha256, verifiedAt: pay.verifiedAt,
      });
    } else if (isOpen(e.status)) {
      pending += amount;
      line.pending += amount;
    } // "rechazado" counts nowhere
    cats.set(category, line);
  }
  for (const id of bySig.keys()) {
    const e = expenses.find((x) => x.id === id);
    if (e && e.status !== "pagado") throw new Error(`Payment recorded for expense ${id} that is not paid`);
  }

  return {
    fundId: ledger.fundId,
    totalIncomeUnits: toUnits(totalIncome),
    paidUnits: toUnits(paid),
    pendingUnits: toUnits(pending),
    balanceUnits: (totalIncome - paid).toString(),
    freeUnits: (totalIncome - paid - pending).toString(),
    expensesByCategory: [...cats.entries()]
      .filter(([, v]) => v.paid > 0n || v.pending > 0n)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([category, v]) => ({ category, paidUnits: toUnits(v.paid), pendingUnits: toUnits(v.pending) })),
    payments: payments.sort((a, b) => a.verifiedAt.localeCompare(b.verifiedAt)),
  };
}
