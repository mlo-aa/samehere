// The tracker of a spending request: Requested -> Approval 1..N -> Paid -> Verified on-chain. Pure: it only arranges what is known.
// Approvals live on the chain, which gives no time per vote, so a time is shown only where the database knows one.
export type StepState = "done" | "current" | "pending" | "rejected";
export type StepKey = "requested" | "approval" | "approved" | "paid" | "verified" | "rejected";
export interface TimelineStep {
  key: StepKey;
  /** For `approval`: which vote this is (1-based) and how many are needed. */
  index?: number; of?: number;
  state: StepState;
  at: string | null;
  /** A ROLE ("Requester", "Admin"), never an email. The members-only view may add `name`. */
  role: "requester" | "admin" | "server" | null;
  name?: string;
  txUrl?: string;
}

export interface TimelineInput {
  status: "solicitado" | "propuesto" | "aprobado" | "pagado" | "rechazado";
  createdAt: string;
  /** Approvals the organization needs (its declared threshold) and the votes already on the chain. */
  needed: number;
  approvals: number;
  /** Who voted, in order, for the members-only view. Empty or shorter when unknown. */
  approverNames?: string[];
  requesterName?: string;
  approvedAt?: string | null;
  rejectedAt?: string | null;
  verifiedAt?: string | null;
  txUrl?: string | null;
  /** Public view: one "Approved" step instead of one per vote, and no names. */
  summary?: boolean;
}

/** The public (summary) view says nothing about WHO did each step, not even by role: only what happened and when. */
export function buildTimeline(i: TimelineInput): TimelineStep[] {
  const steps = buildSteps(i);
  return i.summary ? steps.map((s) => ({ ...s, role: null })) : steps;
}

function buildSteps(i: TimelineInput): TimelineStep[] {
  const paid = i.status === "pagado";
  const rejected = i.status === "rechazado";
  const approved = paid || i.status === "aprobado";
  const votes = approved ? Math.max(i.approvals, i.needed) : i.approvals;
  const steps: TimelineStep[] = [{ key: "requested", state: "done", at: i.createdAt, role: "requester", ...(!i.summary && i.requesterName ? { name: i.requesterName } : {}) }];

  if (i.summary) {
    steps.push({ key: "approved", of: i.needed, state: approved ? "done" : rejected ? "pending" : "current", at: approved ? i.approvedAt ?? null : null, role: "admin" });
  } else {
    for (let k = 1; k <= i.needed; k++) {
      const done = votes >= k;
      const state: StepState = done ? "done" : rejected ? "pending" : k === votes + 1 && i.status !== "solicitado" ? "current" : "pending";
      steps.push({ key: "approval", index: k, of: i.needed, state, at: done && k === i.needed ? i.approvedAt ?? null : null, role: "admin", ...(done && i.approverNames?.[k - 1] ? { name: i.approverNames[k - 1] } : {}) });
    }
  }
  if (rejected) { steps.push({ key: "rejected", state: "rejected", at: i.rejectedAt ?? null, role: "admin" }); return steps; }
  steps.push({ key: "paid", state: paid ? "done" : approved ? "current" : "pending", at: paid ? i.verifiedAt ?? null : null, role: paid ? "admin" : null, ...(paid && i.txUrl ? { txUrl: i.txUrl } : {}) });
  steps.push({ key: "verified", state: paid ? "done" : "pending", at: paid ? i.verifiedAt ?? null : null, role: paid ? "server" : null, ...(paid && i.txUrl ? { txUrl: i.txUrl } : {}) });
  // A request still waiting to be proposed is "current" at the first step.
  if (i.status === "solicitado") steps[0].state = "current";
  return steps;
}
