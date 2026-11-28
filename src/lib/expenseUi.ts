import type { ExpenseStatus } from "@/domain/expense";

// "Paid" is shown ONLY for an expense the server verifier marked as paid after checking the chain (CLAUDE.md rule 7).
export const STATUS_LABEL: Record<ExpenseStatus, string> = {
  solicitado: "Requested",
  propuesto: "Awaiting approvals",
  aprobado: "Approved · ready to pay",
  pagado: "Paid · verified on-chain",
  rechazado: "Rejected",
};
export const STATUS_STYLE: Record<ExpenseStatus, string> = {
  solicitado: "bg-sky-100 text-ink",
  propuesto: "bg-sky-100 text-ink",
  aprobado: "bg-lime-200 text-ink",
  pagado: "bg-lime text-ink",
  rechazado: "bg-stone text-ink",
};
