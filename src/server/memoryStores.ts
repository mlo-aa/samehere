import type { ExpenseStatus } from "@/domain/expense";
import type { ProposalStore } from "./proposals";

/** In-memory ProposalStore that enforces the same rules as the database functions. Tests and scripts only. */
export class MemoryProposalStore implements ProposalStore {
  status = new Map<string, ExpenseStatus>();
  proposals = new Map<string, { chainRef: string; status: string; executeSignature?: string; verifiedAt?: Date }>();
  failures: { expenseId: string; reason: string; signature: string }[] = [];
  paidSignatures = new Set<string>();

  seed(expenseId: string, status: ExpenseStatus = "solicitado") { this.status.set(expenseId, status); }

  async register(expenseId: string, chainRef: string) {
    if (this.status.get(expenseId) !== "solicitado") throw new Error("the expense is not a pending request");
    if ([...this.proposals.values()].some((p) => p.chainRef === chainRef)) throw Object.assign(new Error("duplicate chain proposal"), { code: "23505" });
    this.proposals.set(expenseId, { chainRef, status: "activa" });
    this.status.set(expenseId, "propuesto");
  }
  async advance(expenseId: string, from: ExpenseStatus, to: ExpenseStatus) {
    const ok = [["propuesto", "aprobado"], ["propuesto", "rechazado"], ["aprobado", "rechazado"]].some(([f, t]) => f === from && t === to);
    if (!ok) throw new Error(`transition ${from} -> ${to} is not allowed`);
    if (this.status.get(expenseId) !== from) return false;
    this.status.set(expenseId, to);
    const p = this.proposals.get(expenseId);
    if (p) p.status = to === "aprobado" ? "aprobada" : "rechazada";
    return true;
  }
  async markPaid(expenseId: string, signature: string, verifiedAt: Date) {
    if (this.status.get(expenseId) !== "aprobado") throw new Error("the expense is not approved, so it cannot be marked as paid");
    if (this.paidSignatures.has(signature)) throw Object.assign(new Error("signature already used"), { code: "23505" });
    this.paidSignatures.add(signature);
    this.proposals.set(expenseId, { ...this.proposals.get(expenseId)!, status: "ejecutada", executeSignature: signature, verifiedAt });
    this.status.set(expenseId, "pagado");
  }
  async recordFailure(expenseId: string, reason: string, signature: string) { this.failures.push({ expenseId, reason, signature }); }
}
