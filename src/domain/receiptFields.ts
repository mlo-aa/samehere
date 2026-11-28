import { z } from "zod";
import { EXPENSE_CATEGORIES } from "./categories";
import { parseUnits } from "./money";

const isRealDate = (s: string) => {
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};

/** What a person types from the receipt. All of it is a claim by the requester, shown as such. */
export const receiptFieldsSchema = z.object({
  provider: z.string().trim().min(1, "Who issued the receipt?").max(120),
  amountUnits: z.string().regex(/^[0-9]+$/, "Amount must be a whole number of minimum units").refine((v) => /^[0-9]+$/.test(v) && BigInt(v) > 0n, "Amount must be greater than zero"),
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{2,8}$/, "Use a currency code like USDC, USD or CRC"),
  date: z.string().refine(isRealDate, "Use a real date (YYYY-MM-DD)"),
  category: z.enum(EXPENSE_CATEGORIES),
});
export type ReceiptFields = z.infer<typeof receiptFieldsSchema>;

/** Receipt dates cannot be in the future (one day of slack for time zones). */
export function isDateNotFuture(date: string, now: Date = new Date()): boolean {
  return new Date(`${date}T00:00:00Z`).getTime() <= now.getTime() + 24 * 3600 * 1000;
}

export interface AmountComparison { matches: boolean; requestedUnits: string; receiptUnits: string; differenceUnits: string }
/** The receipt amount and the requested amount are typed separately: flag any difference instead of assuming. */
export function compareAmounts(requestedUnits: string, receiptUnits: string): AmountComparison {
  const diff = parseUnits(requestedUnits) - parseUnits(receiptUnits);
  return { matches: diff === 0n, requestedUnits, receiptUnits, differenceUnits: diff.toString() };
}
