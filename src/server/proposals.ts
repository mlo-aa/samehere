// Proposal lifecycle on the server. The chain is the source of truth for votes and execution; the database only
// records what this code has checked there. Money state ('pagado') is reachable ONLY through verifyAndMarkPaid.
import type { ChainReader, PaymentRequest, ProposalRef, ProposalState, TreasuryRef } from "@/chain/port";
import { transitionExpense, type ExpenseStatus } from "@/domain/expense";
import { checkLiquidity, type ExpenseRow, type IncomeRow } from "@/domain/liquidity";
import { hasEnoughApprovals, paymentReadiness, type DeclaredTeam } from "@/domain/readiness";

export class ProposalError extends Error {
  constructor(message: string, readonly status: number, readonly code: "not_pending" | "no_receipt" | "liquidity" | "mismatch" | "duplicate" | "not_on_chain" | "bad_state" | "has_proposal" | "team_incomplete" | "chain_unavailable",
    readonly details?: Record<string, unknown>) {
    super(message);
    this.name = "ProposalError";
  }
}

export interface ExpenseRec { id: string; fundId: string; status: ExpenseStatus; amountUnits: string; payoutAddress: string; receiptSha256: string | null }
export interface Ledger { incomes: IncomeRow[]; expenses: ExpenseRow[]; reserveUnits: string }

/** Writes are atomic database functions that only the service role can run (see the migration). */
export interface ProposalStore {
  register(expenseId: string, chainRef: string, payload: unknown, createdBy: string): Promise<void>;
  /** Moves an expense along a transition the chain can cause. False if it was no longer in `from`. */
  advance(expenseId: string, from: ExpenseStatus, to: ExpenseStatus): Promise<boolean>;
  markPaid(expenseId: string, signature: string, verifiedAt: Date): Promise<void>;
  recordFailure(expenseId: string, reason: string, signature: string): Promise<void>;
}

/** What the proposal MUST pay, derived from the expense in the database, never from the client. */
export const expectedPayment = (e: ExpenseRec): PaymentRequest => ({ to: e.payoutAddress, amountUnits: e.amountUnits, ...(e.receiptSha256 ? { memo: e.receiptSha256 } : {}) });

/**
 * No payment is proposed unless the multisig ON THE CHAIN has the team the organization declares (for example 2 of 3).
 * Fails closed: if the chain cannot be read, nothing is proposed.
 */
export async function assertTeamComplete(reader: ChainReader, treasury: TreasuryRef, declared: DeclaredTeam): Promise<void> {
  let cfg;
  try {
    cfg = await reader.getTreasuryConfig(treasury.multisigRef);
  } catch {
    throw new ProposalError("Could not read the shared account from the chain. Try again in a moment.", 502, "chain_unavailable");
  }
  const r = paymentReadiness(declared, { threshold: cfg.threshold, members: cfg.members.length });
  if (!r.ready) throw new ProposalError(r.message, 409, "team_incomplete", { reason: r.reason, missingMembers: r.missingMembers });
}

/** Step 1: may a proposal be created for this expense? Blocks when either free amount would be negative. */
export async function prepareProposal(
  reader: ChainReader, i: { treasury: TreasuryRef; expense: ExpenseRec; ledger: Ledger; hasProposal: boolean; declared: DeclaredTeam },
): Promise<PaymentRequest> {
  const { expense } = i;
  await assertTeamComplete(reader, i.treasury, i.declared);
  if (i.hasProposal) throw new ProposalError("This request already has a proposal", 409, "has_proposal");
  if (expense.status !== "solicitado") throw new ProposalError("Only a pending request can get a proposal", 409, "not_pending");
  if (!expense.receiptSha256) throw new ProposalError("Attach the receipt before proposing the payment", 409, "no_receipt");

  const balanceUnits = await reader.getTreasuryBalance(i.treasury);
  // The expense itself is already in the ledger as "solicitado", so it already counts as an open obligation.
  const check = checkLiquidity({ fundId: expense.fundId, incomes: i.ledger.incomes, expenses: i.ledger.expenses, balanceUnits, reserveUnits: i.ledger.reserveUnits });
  if (!check.allowed) {
    throw new ProposalError(
      check.reasons.includes("fund") && check.reasons.includes("treasury") ? "Not enough free money in the fund or in the treasury"
        : check.reasons.includes("fund") ? "Not enough free money in this fund" : "Not enough free money in the treasury",
      409, "liquidity", { reasons: check.reasons, fundFreeUnits: check.fundFree.toString(), treasuryFreeUnits: check.treasuryFree.toString() },
    );
  }
  return expectedPayment(expense);
}

/** Step 2: an admin created the proposal on the chain. Record it only if the chain says it pays exactly what the expense says. */
export async function registerProposal(
  deps: { reader: ChainReader; store: ProposalStore },
  i: { treasury: TreasuryRef; expense: ExpenseRec; ledger: Ledger; hasProposal: boolean; chainRef: string; createdBy: string; declared: DeclaredTeam },
): Promise<void> {
  const want = await prepareProposal(deps.reader, i); // conditions and liquidity are checked again: things may have changed
  const ref: ProposalRef = { chainRef: i.chainRef };

  let state: ProposalState;
  let details;
  try {
    state = await deps.reader.getProposalState(i.treasury, ref);
    details = await deps.reader.getProposalDetails(i.treasury, ref);
  } catch (e) {
    throw new ProposalError(`The proposal could not be read from the chain: ${(e as Error).message}`, 422, "not_on_chain");
  }
  if (state.status !== "activa") throw new ProposalError(`The on-chain proposal is already ${state.status}`, 409, "mismatch", { field: "status" });
  const diffs: string[] = [];
  if (details.to !== want.to) diffs.push("recipient");
  if (details.amountUnits !== want.amountUnits) diffs.push("amount");
  if (details.assetId !== i.treasury.asset.id) diffs.push("asset");
  if ((details.memo ?? null) !== (want.memo ?? null)) diffs.push("receipt memo");
  if (diffs.length) throw new ProposalError(`The on-chain proposal does not match this request (${diffs.join(", ")})`, 409, "mismatch", { fields: diffs });

  try {
    await deps.store.register(i.expense.id, i.chainRef, { memo: want.memo }, i.createdBy);
  } catch (e) {
    if ((e as { code?: string }).code === "23505") throw new ProposalError("That on-chain proposal is already used by another request", 409, "duplicate");
    throw e;
  }
}

export type PaymentVerdict = { paid: true; signature: string; already?: boolean } | { paid: false; reason: string };

/**
 * The ONLY path to 'pagado'. Marks an expense as paid after checking on the chain that:
 * the proposal is executed, the transaction succeeded, and the right token, amount, recipient (and memo) moved.
 */
export async function verifyAndMarkPaid(
  deps: { reader: ChainReader; store: ProposalStore; now?: () => Date },
  i: { treasury: TreasuryRef; expense: ExpenseRec; proposal: ProposalRef; state: ProposalState; signature: string },
): Promise<PaymentVerdict> {
  const { expense, signature } = i;
  if (expense.status === "pagado") return { paid: true, signature, already: true };
  if (expense.status !== "aprobado") throw new ProposalError(`The request is ${expense.status}, not approved`, 409, "bad_state");
  if (i.state.status !== "ejecutada") return { paid: false, reason: `the on-chain proposal is ${i.state.status}, not executed` };
  if (i.state.executeSignature && i.state.executeSignature !== signature) {
    return { paid: false, reason: "that transaction is not the one that executed this proposal" };
  }

  let v;
  try {
    v = await deps.reader.verifyPayment(i.treasury, expectedPayment(expense), signature);
  } catch (e) {
    return { paid: false, reason: `verification error: ${(e as Error).message}` };
  }
  if (!v.ok) {
    await deps.store.recordFailure(expense.id, v.reason ?? "verification failed", signature);
    return { paid: false, reason: v.reason ?? "verification failed" };
  }
  transitionExpense("aprobado", "pagado", "verifier"); // the state machine must agree
  await deps.store.markPaid(expense.id, signature, (deps.now ?? (() => new Date()))());
  return { paid: true, signature };
}

export interface SyncResult { expense: ExpenseStatus; chain: ProposalState["status"]; paid?: PaymentVerdict; awaitingSignature?: boolean; held?: "team_incomplete" }

/** Reads the proposal from the chain and brings the expense in line with it. Safe to call any time, by anyone. */
export async function syncProposal(
  deps: { reader: ChainReader; store: ProposalStore; now?: () => Date },
  i: { treasury: TreasuryRef; expense: ExpenseRec; proposal: ProposalRef; clientSignature?: string; declared: DeclaredTeam },
): Promise<SyncResult> {
  let status = i.expense.status;
  if (status === "pagado" || status === "rechazado" || status === "solicitado") return { expense: status, chain: "activa" };

  const state = await deps.reader.getProposalState(i.treasury, i.proposal);
  const advance = async (to: ExpenseStatus) => {
    transitionExpense(status, to, "verifier");
    if (await deps.store.advance(i.expense.id, status, to)) status = to;
  };

  if (state.status === "rechazada") {
    await advance("rechazado");
    return { expense: status, chain: state.status };
  }
  // "Approved" needs the approvals the ORGANIZATION declares, not just the threshold the chain happens to have: a multisig that is
  // still at threshold 1 can say "approved" with one vote, and that must never move the request toward payment.
  if (state.status === "aprobada" || state.status === "ejecutada") {
    // Two independent checks, both must pass: the votes reach the declared threshold, AND the multisig on the chain (read now) has the
    // declared team. Unreadable chain = not ready.
    let teamReady = false;
    try {
      const cfg = await deps.reader.getTreasuryConfig(i.treasury.multisigRef);
      teamReady = paymentReadiness(i.declared, { threshold: cfg.threshold, members: cfg.members.length }).ready;
    } catch { /* fail closed */ }
    if (!teamReady || !hasEnoughApprovals(i.declared, { approvals: state.approvals.length, threshold: state.threshold })) {
      return { expense: status, chain: state.status, held: "team_incomplete" };
    }
  }
  if ((state.status === "aprobada" || state.status === "ejecutada") && status === "propuesto") await advance("aprobado");
  if (state.status === "ejecutada" && status === "aprobado") {
    const signature = state.executeSignature ?? i.clientSignature;
    if (!signature) return { expense: status, chain: state.status, awaitingSignature: true };
    const paid = await verifyAndMarkPaid(deps, { treasury: i.treasury, expense: { ...i.expense, status }, proposal: i.proposal, state, signature });
    return { expense: paid.paid ? "pagado" : status, chain: state.status, paid };
  }
  return { expense: status, chain: state.status };
}

/** Service-role implementation: every call is one of the atomic, service-only database functions. */
export interface RpcClient {
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }>;
  from(table: "events"): { insert(row: Record<string, unknown>): PromiseLike<{ error: { message: string } | null }> };
}
export function supabaseProposalStore(db: RpcClient, orgId: string): ProposalStore {
  const fail = (e: { message: string; code?: string }) => Object.assign(new Error(e.message), { code: e.code });
  return {
    async register(expenseId, chainRef, payload, createdBy) {
      const { error } = await db.rpc("register_proposal", { _expense: expenseId, _chain_ref: chainRef, _payload: payload, _created_by: createdBy });
      if (error) throw fail(error);
    },
    async advance(expenseId, from, to) {
      const { data, error } = await db.rpc("advance_expense", { _expense: expenseId, _from: from, _to: to });
      if (error) throw fail(error);
      return data === true;
    },
    async markPaid(expenseId, signature, verifiedAt) {
      const { error } = await db.rpc("mark_expense_paid", { _expense: expenseId, _signature: signature, _verified_at: verifiedAt.toISOString() });
      if (error) throw fail(error);
    },
    async recordFailure(expenseId, reason, signature) {
      await db.from("events").insert({ org_id: orgId, actor: "verifier", type: "payment.verification_failed", payload: { expense_id: expenseId, reason, signature } });
    },
  };
}
