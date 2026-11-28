export const EXPENSE_STATUSES = ["solicitado", "propuesto", "aprobado", "pagado", "rechazado"] as const;
export type ExpenseStatus = (typeof EXPENSE_STATUSES)[number];

/** Who is asking for the transition. Only the verifier may move an expense to "pagado". */
export type Actor = "requester" | "admin" | "verifier";

export const OPEN_STATUSES: readonly ExpenseStatus[] = ["solicitado", "propuesto", "aprobado"];
export const isOpen = (s: ExpenseStatus) => OPEN_STATUSES.includes(s);

const NEXT: Record<ExpenseStatus, readonly ExpenseStatus[]> = {
  solicitado: ["propuesto", "rechazado"],
  propuesto: ["aprobado", "rechazado"],
  aprobado: ["pagado", "rechazado"],
  pagado: [],
  rechazado: [],
};

export class InvalidTransitionError extends Error {
  constructor(from: ExpenseStatus, to: ExpenseStatus, reason?: string) {
    super(`Invalid expense transition ${from} -> ${to}${reason ? `: ${reason}` : ""}`);
    this.name = "InvalidTransitionError";
  }
}

export function canTransition(from: ExpenseStatus, to: ExpenseStatus): boolean {
  return NEXT[from].includes(to);
}

/** Returns the new status or throws. Never mutates. */
export function transitionExpense(from: ExpenseStatus, to: ExpenseStatus, actor: Actor): ExpenseStatus {
  if (!EXPENSE_STATUSES.includes(from) || !EXPENSE_STATUSES.includes(to)) {
    throw new InvalidTransitionError(from, to, "unknown status");
  }
  if (!canTransition(from, to)) throw new InvalidTransitionError(from, to);
  if (to === "pagado" && actor !== "verifier") {
    throw new InvalidTransitionError(from, to, "only the server verifier can mark an expense as paid");
  }
  return to;
}
