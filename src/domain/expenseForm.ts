// Live validation of the "New spending request" form. Each entry is an English message (translated by the form) plus its variables.
import { parseDecimalToUnits } from "./money";

export interface FieldError { msg: string; vars?: Record<string, string | number> }
export interface ExpenseFormValues { concept: string; amount: string; rAmount: string; provider: string; currency: string; date: string; fundId: string; category: string }
export type ExpenseFormErrors = Partial<Record<keyof ExpenseFormValues, FieldError>>;

export function amountError(raw: string, decimals: number): FieldError | null {
  const v = raw.trim();
  if (!v) return { msg: "Enter an amount" };
  if (!/^[0-9]+(\.[0-9]+)?$/.test(v)) return { msg: "Use numbers like 1000 or 1000.50" };
  try {
    if (parseDecimalToUnits(v, decimals) <= 0n) return { msg: "Amount must be greater than zero" };
  } catch {
    return { msg: "Too many decimals (max {n})", vars: { n: decimals } };
  }
  return null;
}

export function validateExpenseForm(v: ExpenseFormValues, decimals: number, today: Date = new Date()): ExpenseFormErrors {
  const e: ExpenseFormErrors = {};
  if (!v.fundId) e.fundId = { msg: "Choose a fund" };
  if (!v.concept.trim()) e.concept = { msg: "Say what this is for" };
  const a = amountError(v.amount, decimals); if (a) e.amount = a;
  const r = amountError(v.rAmount, decimals); if (r) e.rAmount = r;
  if (!v.provider.trim()) e.provider = { msg: "Who issued the receipt?" };
  if (!/^[A-Za-z]{2,8}$/.test(v.currency.trim())) e.currency = { msg: "Use a currency code like USDC, USD or CRC" };
  if (!v.date) e.date = { msg: "Pick the receipt date" };
  else if (new Date(`${v.date}T00:00:00Z`).getTime() > today.getTime() + 24 * 3600 * 1000) e.date = { msg: "The receipt date is in the future" };
  if (!v.category) e.category = { msg: "Choose a category" };
  return e;
}
