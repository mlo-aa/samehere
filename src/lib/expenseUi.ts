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
  aprobado: "bg-sky-100 text-ink ring-1 ring-ocean-400",
  pagado: "bg-ink text-white",
  rechazado: "bg-stone text-ink",
};

// What to tell the person after "Verify" or "Execute". "Verified" wording only when the server answered paid === true
// (CLAUDE.md rule 7: nothing says paid or verified before the server verified it on the chain).
export type Outcome = { kind: "success" | "info"; message: string };
export const VERIFYING: Outcome = { kind: "info", message: "Still checking the payment on-chain" };
export const verifyOutcome = (paid?: { paid: boolean }): Outcome => (paid?.paid === true ? { kind: "success", message: "Payment verified" } : VERIFYING);
export const executeOutcomes = (paid?: { paid: boolean }): Outcome[] => [{ kind: "success", message: "Payment executed" }, verifyOutcome(paid)];
