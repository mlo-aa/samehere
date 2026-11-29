// Is the organization allowed to move money? Pure TS. An organization DECLARES a team (for example "2 of 3"); the chain says
// what the multisig really is. Payments are allowed only when the chain matches the declaration, never because the database says so.

export interface DeclaredTeam { threshold: number; members: number }
export interface ChainTeam { threshold: number; members: number }

export const DEFAULT_TEAM: DeclaredTeam = { threshold: 2, members: 3 };

export type Readiness =
  | { ready: true }
  | { ready: false; reason: "needs_members" | "threshold_too_low" | "invalid"; missingMembers: number; message: string };

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/** Fails closed: anything unexpected (bad numbers) is "not ready". */
export function paymentReadiness(declared: DeclaredTeam, chain: ChainTeam): Readiness {
  const ok = (n: number) => Number.isInteger(n) && n >= 1;
  if (![declared.threshold, declared.members, chain.threshold, chain.members].every(ok) || declared.threshold > declared.members) {
    return { ready: false, reason: "invalid", missingMembers: 0, message: "The organization's approval rules could not be checked." };
  }
  const missing = Math.max(0, declared.members - chain.members);
  if (missing > 0) {
    return {
      ready: false, reason: "needs_members", missingMembers: missing,
      message: `Payments are off until the team is complete: ${chain.members} of ${declared.members} admins are on the shared account (${missing} more ${plural(missing, "admin is", "admins are")} needed).`,
    };
  }
  if (chain.threshold < declared.threshold) {
    return {
      ready: false, reason: "threshold_too_low", missingMembers: 0,
      message: `Payments are off: the shared account asks for ${chain.threshold} approval${chain.threshold === 1 ? "" : "s"} but this organization requires ${declared.threshold}.`,
    };
  }
  return { ready: true };
}

/**
 * The next step while the team is being built. With every seat but one filled, the new member comes in together with the
 * higher threshold, so the account is never left with a full team and an easy threshold. If the chain is ALREADY stuck there
 * (all seats filled, threshold still low), the only step left is the threshold change, with no new member.
 */
export function nextTeamStep(declared: DeclaredTeam, chain: ChainTeam): { addMember: boolean; newThreshold: number | null; finishThreshold?: boolean } {
  if (chain.members === declared.members && chain.threshold < declared.threshold) return { addMember: false, newThreshold: declared.threshold, finishThreshold: true };
  const after = chain.members + 1;
  if (after > declared.members) return { addMember: false, newThreshold: null };
  const wantThreshold = after === declared.members ? declared.threshold : chain.threshold;
  return { addMember: true, newThreshold: wantThreshold !== chain.threshold ? wantThreshold : null };
}

/**
 * Is this change to the shared account allowed for an organization that declares `declared`? Used by every adapter right before it
 * signs, so an old or hand-made plan can never leave a full team at an easy threshold (or add a seat beyond the declared team).
 * `member` absent = threshold-only change (finishing a stuck setup). Throws with the reason.
 */
export function assertTeamChange(declared: DeclaredTeam, current: ChainTeam, input: { member?: string; newThreshold?: number }): void {
  const threshold = input.newThreshold ?? current.threshold;
  if (input.member === undefined) {
    if (current.members !== declared.members || current.threshold >= declared.threshold || input.newThreshold !== declared.threshold) {
      throw new Error("A threshold-only change is allowed only when every seat is filled and the threshold is below the declared one, and it must set the declared threshold");
    }
    return;
  }
  const after = current.members + 1;
  if (after > declared.members) throw new Error(`This organization declares ${declared.members} admins: there is no free seat`);
  if (after === declared.members && threshold !== declared.threshold) {
    throw new Error(`The last admin must come in together with the declared threshold (${declared.threshold}), or the team would be full at an easier threshold`);
  }
}

/** A proposal counts as approved only with the approvals the organization DECLARES, whatever threshold the chain happens to have. */
export function hasEnoughApprovals(declared: DeclaredTeam, votes: { approvals: number; threshold: number }): boolean {
  const need = Math.max(declared.threshold, votes.threshold);
  return Number.isInteger(votes.approvals) && Number.isInteger(need) && need >= 1 && votes.approvals >= need;
}
