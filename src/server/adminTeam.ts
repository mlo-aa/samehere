// Building the admin team after the organization exists. Pure TS: the routes read the chain and the database and pass the facts in.
// The chain is the only authority on who is an admin; an invitation here is just "this email is expected to become that member".
import { nextTeamStep, type DeclaredTeam } from "@/domain/readiness";

export class TeamError extends Error {
  constructor(message: string, readonly status: number, readonly code: "not_bootstrap" | "team_full" | "duplicate" | "no_wallet" | "already_member" | "invalid_email" | "not_v2" | "not_admin" | "pending_replace" | "team_incomplete" | "self_replace") {
    super(message);
    this.name = "TeamError";
  }
}

export interface InviteRow { id: string; /** null until someone accepts an app-generated invitation (migration 0013) */ email: string | null; wallet: string | null; wallet_linked_at: string | null; /** the admin this person takes over from (contract v2 rotation); null for a normal invitation */ replaces_wallet?: string | null; added_on_chain_at: string | null; accepted_at?: string | null; expires_at?: string }
export interface ChainTeamState { members: string[]; threshold: number }

export type InviteStage = "needs_wallet" | "ready_to_add" | "on_chain" | "active" | "replaced";

/** Where an invited admin stands, judged by what the CHAIN says about their wallet. */
export function inviteStage(invite: InviteRow, chain: ChainTeamState | null): InviteStage {
  if (!invite.wallet) return "needs_wallet";
  if (!chain || !chain.members.includes(invite.wallet)) return invite.added_on_chain_at && chain ? "replaced" : "ready_to_add"; // was an admin once, no longer on the account: a reader now
  return invite.added_on_chain_at ? "active" : "on_chain";
}

/** May one more admin be invited (by link + code, no email)? Only while the team is being built (threshold 1) and there is a free seat. */
export function checkSeat(i: { declared: DeclaredTeam; chain: ChainTeamState; invites: InviteRow[] }): void {
  if (i.chain.threshold !== 1) throw new TeamError("The shared account already asks for more than one approval, so changing the team needs the team's approvals.", 409, "not_bootstrap");
  const waiting = i.invites.filter((x) => !x.added_on_chain_at && (!x.wallet || !i.chain.members.includes(x.wallet))).length;
  if (i.chain.members.length + waiting >= i.declared.members) throw new TeamError("Every admin seat already has a person or an invitation.", 409, "team_full");
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** May this email be invited as one more admin? Only while the team is being built (threshold 1) and there is a free seat. */
export function checkInvite(i: { declared: DeclaredTeam; chain: ChainTeamState; invites: InviteRow[]; email: string; memberEmails: string[] }): string {
  const email = i.email.trim().toLowerCase();
  if (!EMAIL.test(email) || email.length > 254) throw new TeamError("Enter a valid email address.", 422, "invalid_email");
  if (i.chain.threshold !== 1) throw new TeamError("The shared account already asks for more than one approval, so changing the team needs the team's approvals.", 409, "not_bootstrap");
  const waiting = i.invites.filter((x) => !x.added_on_chain_at && (!x.wallet || !i.chain.members.includes(x.wallet))).length;
  if (i.chain.members.length + waiting >= i.declared.members) throw new TeamError("Every admin seat already has a person or an invitation.", 409, "team_full");
  if (i.invites.some((x) => x.email === email) || i.memberEmails.includes(email)) throw new TeamError("That email is already an admin or has an invitation.", 409, "duplicate");
  return email;
}

/** What the admin's wallet must sign to bring this invited person onto the shared account. Refuses anything off the bootstrap path. */
export function planAddMember(i: { declared: DeclaredTeam; chain: ChainTeamState; invite: InviteRow }): { member: string; newThreshold?: number } {
  if (i.chain.threshold !== 1) throw new TeamError("The shared account already asks for more than one approval, so changing the team needs the team's approvals.", 409, "not_bootstrap");
  if (!i.invite.wallet) throw new TeamError("This person has not created their wallet yet.", 409, "no_wallet");
  if (i.chain.members.includes(i.invite.wallet)) throw new TeamError("This wallet is already on the shared account.", 409, "already_member");
  if (i.invite.added_on_chain_at) throw new TeamError("This person was replaced and is a reader now.", 409, "already_member");
  const step = nextTeamStep(i.declared, { threshold: i.chain.threshold, members: i.chain.members.length });
  if (!step.addMember) throw new TeamError(step.finishThreshold ? "Every seat is filled: only the approvals still need to be raised." : "The team is already complete.", 409, "team_full");
  return { member: i.invite.wallet, ...(step.newThreshold !== null ? { newThreshold: step.newThreshold } : {}) };
}

/** A stuck setup (every seat filled, threshold still low): the only thing left to sign is the threshold, with no new member. */
export function planFinishThreshold(i: { declared: DeclaredTeam; chain: ChainTeamState }): { newThreshold: number } {
  const step = nextTeamStep(i.declared, { threshold: i.chain.threshold, members: i.chain.members.length });
  if (!step.finishThreshold || step.newThreshold === null) throw new TeamError("Nothing to finish: the team is not full, or the approvals are already right.", 409, "team_full");
  if (i.chain.threshold !== 1) throw new TeamError("The shared account already asks for more than one approval, so changing the team needs the team's approvals.", 409, "not_bootstrap");
  return { newThreshold: step.newThreshold };
}

/** A replacement (propose_replace) is for a COMPLETE team: as many admins on the chain as the team declared. Until then the seats are filled with add_member. */
export const teamIsComplete = (declared: DeclaredTeam, chain: ChainTeamState): boolean => chain.members.length >= declared.members;
const INCOMPLETE = "The team is not complete yet. Add the missing admins first; an admin can only be replaced once every seat is filled.";
const SELF_REPLACE = "You cannot replace yourself. Another admin has to propose it.";

/**
 * May a replacement proposal be approved or applied right now? Not while the team is incomplete: with the approvals still at 1 a single signature would swap
 * the admin. (A proposal opened before this rule can still be pending on the chain; contract v2 cannot refuse it, so the app does.)
 */
export function checkReplaceVote(i: { declared: DeclaredTeam; chain: ChainTeamState }): void {
  if (!teamIsComplete(i.declared, i.chain)) throw new TeamError(INCOMPLETE, 409, "team_incomplete");
}

/** May an invitation be made for the person who will take over the seat of `replaces`? Needs a v2 treasury and a complete team; the seat is not free, it is swapped. */
export function checkReplaceInvite(i: { version: number; declared: DeclaredTeam; chain: ChainTeamState; invites: InviteRow[]; replaces: string; /** the admin asking (their linked wallet), if known */ caller?: string | null }): void {
  if (i.version < 2) throw new TeamError("This shared account was created with the first contract version and cannot change its admins. Create a new one.", 409, "not_v2");
  if (!teamIsComplete(i.declared, i.chain)) throw new TeamError(INCOMPLETE, 409, "team_incomplete");
  if (!i.chain.members.includes(i.replaces)) throw new TeamError("That wallet is not an admin of the shared account.", 409, "not_admin");
  if (i.caller && i.caller === i.replaces) throw new TeamError(SELF_REPLACE, 409, "self_replace");
  if (i.invites.some((x) => x.replaces_wallet === i.replaces && !i.chain.members.includes(x.wallet ?? ""))) throw new TeamError("There is already an invitation for the replacement of that admin.", 409, "pending_replace");
}

/** What the admin's wallet must sign to open the replacement proposal of an invited person. The proposal still needs the team's approvals. */
export function planReplace(i: { version: number; declared: DeclaredTeam; chain: ChainTeamState; invite: InviteRow; caller?: string | null }): { replace: { old: string; next: string } } {
  if (i.version < 2) throw new TeamError("This shared account cannot change its admins.", 409, "not_v2");
  if (!teamIsComplete(i.declared, i.chain)) throw new TeamError(INCOMPLETE, 409, "team_incomplete");
  const old = i.invite.replaces_wallet;
  if (!old) throw new TeamError("This invitation is not for a replacement.", 409, "not_admin");
  if (i.caller && i.caller === old) throw new TeamError(SELF_REPLACE, 409, "self_replace");
  if (!i.invite.wallet) throw new TeamError("This person has not created their wallet yet.", 409, "no_wallet");
  if (!i.chain.members.includes(old)) throw new TeamError("That admin is no longer on the shared account.", 409, "not_admin");
  if (i.chain.members.includes(i.invite.wallet)) throw new TeamError("This wallet is already on the shared account.", 409, "already_member");
  return { replace: { old, next: i.invite.wallet } };
}

/**
 * What the admin's wallet must sign for an invited person, decided by the CHAIN (get_config: who is on the account and the threshold), not by the
 * invitation: while the team is incomplete the person is ADDED (add_member, one signature; the last seat also raises the threshold to the declared
 * one), even if the invitation was made as a replacement. propose_replace is only for a complete team.
 */
export function planInvite(i: { version: number; declared: DeclaredTeam; chain: ChainTeamState; invite: InviteRow; caller?: string | null }): { member: string; newThreshold?: number } | { replace: { old: string; next: string } } {
  if (i.invite.replaces_wallet && teamIsComplete(i.declared, i.chain)) return planReplace(i);
  return planAddMember(i);
}
