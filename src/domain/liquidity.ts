import { isOpen, type ExpenseStatus } from "./expense";
import { parseUnits } from "./money";

export interface IncomeRow { fundId: string | null; amountUnits: string }
export interface ExpenseRow { id?: string; fundId: string; status: ExpenseStatus; amountUnits: string }

const sum = (rows: readonly { amountUnits: string }[]) => rows.reduce((a, r) => a + parseUnits(r.amountUnits), 0n);

/** Fund budget = sum of incomes assigned to the fund. Unassigned incomes (fundId null) count for no fund. */
export function fundBudget(incomes: readonly IncomeRow[], fundId: string): bigint {
  return sum(incomes.filter((i) => i.fundId === fundId));
}

export function fundPaid(expenses: readonly ExpenseRow[], fundId: string): bigint {
  return sum(expenses.filter((e) => e.fundId === fundId && e.status === "pagado"));
}

export function openObligations(expenses: readonly ExpenseRow[], fundId?: string): bigint {
  return sum(expenses.filter((e) => isOpen(e.status) && (fundId === undefined || e.fundId === fundId)));
}

/** Fund free = budget - paid - open obligations of the fund. May be negative. */
export function fundFree(incomes: readonly IncomeRow[], expenses: readonly ExpenseRow[], fundId: string): bigint {
  return fundBudget(incomes, fundId) - fundPaid(expenses, fundId) - openObligations(expenses, fundId);
}

/** Treasury free = on-chain balance - open obligations of the whole organization - reserve. May be negative. */
export function treasuryFree(input: { balanceUnits: string; expenses: readonly ExpenseRow[]; reserveUnits: string }): bigint {
  return parseUnits(input.balanceUnits) - openObligations(input.expenses) - parseUnits(input.reserveUnits);
}

export interface LiquidityCheck {
  allowed: boolean;
  fundFree: bigint;
  treasuryFree: bigint;
  reasons: ("fund" | "treasury")[];
}

/**
 * Blocks the proposal if either free amount would be < 0 (-1 unit blocks, 0 allows).
 * The expense being proposed is normally already in `expenses` as "solicitado", so it is already counted.
 * `additionalUnits` lets callers check an amount that is not in `expenses` yet.
 */
export function checkLiquidity(input: {
  fundId: string;
  incomes: readonly IncomeRow[];
  expenses: readonly ExpenseRow[];
  balanceUnits: string;
  reserveUnits: string;
  additionalUnits?: string;
}): LiquidityCheck {
  const extra = input.additionalUnits ? parseUnits(input.additionalUnits) : 0n;
  const f = fundFree(input.incomes, input.expenses, input.fundId) - extra;
  const t = treasuryFree({ balanceUnits: input.balanceUnits, expenses: input.expenses, reserveUnits: input.reserveUnits }) - extra;
  const reasons: LiquidityCheck["reasons"] = [];
  if (f < 0n) reasons.push("fund");
  if (t < 0n) reasons.push("treasury");
  return { allowed: reasons.length === 0, fundFree: f, treasuryFree: t, reasons };
}

export interface FundSummary { budget: bigint; paid: bigint; open: bigint; free: bigint }
/** Where a fund's money is: assigned (budget), already paid, reserved by open requests, and what is still free. */
export function fundSummary(incomes: readonly IncomeRow[], expenses: readonly ExpenseRow[], fundId: string): FundSummary {
  const budget = fundBudget(incomes, fundId), paid = fundPaid(expenses, fundId), open = openObligations(expenses, fundId);
  return { budget, paid, open, free: budget - paid - open };
}
