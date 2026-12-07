// The invited person's side. They prove the mailbox (signed in by an email link), their Pollar wallet is the one they proved they control
// (user_wallets, written only by the server), and the CHAIN says whether that wallet is a member of the shared account. Only then do they
// become an admin. The wallet is never taken from the browser, so nobody can claim someone else's seat.
import type { ChainReader } from "@/chain/port";
import { TeamError } from "./adminTeam";

export interface MyInvite { id: string; orgId: string; chain?: "solana" | "stellar"; multisigRef: string; wallet: string | null; addedOnChain: boolean;
  /** Accepted through an app-generated link/code by THIS account (admin_invites.accepted_by): the invitation itself was the proof. */
  acceptedByUser?: boolean }
export interface ActivationStore {
  invitesForEmail(email: string): Promise<MyInvite[]>;
  /** The wallet this person proved they control, or null while they have not opened their wallet. */
  walletOfUser(userId: string): Promise<string | null>;
  linkWallet(inviteId: string, wallet: string): Promise<void>;
  /** The service-only database function: sets role admin, the wallet and its verification, and consumes the invitation. */
  activate(orgId: string, wallet: string): Promise<void>;
}

export type MyInviteStatus =
  | { orgId: string; chain?: "solana" | "stellar"; stage: "active" }
  | { orgId: string; chain?: "solana" | "stellar"; stage: "needs_wallet" | "waiting_for_admin" | "chain_unavailable"; wallet?: string };

export async function resolveMyInvites(
  deps: { reader: ChainReader | ((chain: "solana" | "stellar") => ChainReader); store: ActivationStore },
  user: { id: string; email: string },
  proof: { emailLinkSession: boolean; /** The organization of the invitation the person just accepted: only that one is looked at (never an older one of the same account). */ orgId?: string },
): Promise<MyInviteStatus[]> {
  // An invitation accepted with its own link/code needs nothing more. A legacy one (made by email) still needs a session that came from an email
  // link: a password session claims nothing from those.
  const mine = (await deps.store.invitesForEmail(user.email.trim().toLowerCase())).filter((i) => !proof.orgId || i.orgId === proof.orgId);
  const usable = mine.filter((i) => proof.emailLinkSession || i.acceptedByUser);
  if (!proof.emailLinkSession && mine.length > 0 && usable.length === 0) throw new TeamError("Open your invitation link to continue.", 403, "invalid_email");
  const out: MyInviteStatus[] = [];
  const wallet = await deps.store.walletOfUser(user.id);
  for (const inv of usable) {
    if (!wallet) { out.push({ orgId: inv.orgId, chain: inv.chain, stage: "needs_wallet" }); continue; }
    if (inv.wallet !== wallet) await deps.store.linkWallet(inv.id, wallet);
    let members: string[];
    try { members = (await (typeof deps.reader === "function" ? deps.reader(inv.chain ?? "solana") : deps.reader).getTreasuryConfig(inv.multisigRef)).members; } catch { out.push({ orgId: inv.orgId, chain: inv.chain, stage: "chain_unavailable", wallet: wallet }); continue; }
    if (!members.includes(wallet)) { out.push({ orgId: inv.orgId, chain: inv.chain, stage: "waiting_for_admin", wallet: wallet }); continue; }
    await deps.store.activate(inv.orgId, wallet);
    out.push({ orgId: inv.orgId, chain: inv.chain, stage: "active" });
  }
  return out;
}
