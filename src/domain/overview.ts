// Numbers for the organization dashboard. Pure and BigInt-only; every figure comes from the same ledger functions the fund screens use.
import { fundSummary, type ExpenseRow, type IncomeRow } from "./liquidity";
import { OPEN_STATUSES, type ExpenseStatus } from "./expense";

export interface OrgTotals { received: bigint; unassigned: bigint; assigned: bigint; paid: bigint; reserved: bigint; free: bigint }

export function orgTotals(incomes: readonly IncomeRow[], expenses: readonly ExpenseRow[], fundIds: readonly string[]): OrgTotals {
  const received = incomes.reduce((a, i) => a + BigInt(i.amountUnits), 0n);
  const unassigned = incomes.filter((i) => !i.fundId).reduce((a, i) => a + BigInt(i.amountUnits), 0n);
  let assigned = 0n, paid = 0n, reserved = 0n, free = 0n;
  for (const id of fundIds) {
    const s = fundSummary(incomes, expenses, id);
    assigned += s.budget; paid += s.paid; reserved += s.open; free += s.free;
  }
  return { received, unassigned, assigned, paid, reserved, free };
}

export const countByStatus = (expenses: readonly { status: string }[]): Record<ExpenseStatus, number> => {
  const out = { solicitado: 0, propuesto: 0, aprobado: 0, pagado: 0, rechazado: 0 } as Record<ExpenseStatus, number>;
  for (const e of expenses) if (e.status in out) out[e.status as ExpenseStatus] += 1;
  return out;
};

export const openCount = (c: Record<ExpenseStatus, number>) => OPEN_STATUSES.reduce((a, s) => a + c[s], 0);

/** Event types the app writes, with a plain-language label (the English text is the translation key). */
export const EVENT_LABEL: Record<string, string> = {
  "organization.created": "Organization created",
  "admin.claimed": "An admin joined",
  "invite.accepted": "An invitation was accepted",
  "fund.created": "Fund created",
  "fund.published": "Public report turned on",
  "fund.unpublished": "Public report turned off",
  "income.assigned": "Income assigned to a fund",
  "receipt.attached": "Receipt attached to a request",
  "proposal.registered": "Payment proposal registered",
  "payment.verified": "Payment verified on-chain",
  "payment.verification_failed": "Payment verification failed",
  "expense.declined": "Request declined",
};
