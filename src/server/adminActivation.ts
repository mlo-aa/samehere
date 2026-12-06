// The invited person's side. They prove the mailbox (signed in by an email link), their Cavos wallet is the one they proved they control
// (user_wallets, written only by the server), and the CHAIN says whether that wallet is a member of the shared account. Only then do they
// become an admin. The wallet is never taken from the browser, so nobody can claim someone else's seat.
import type { ChainReader } from "@/chain/port";
import { TeamError } from "./adminTeam";

export interface MyInvite { id: string; orgId: string; chain?: "solana" | "stellar"; multisigRef: string; wallet: string | null; addedOnChain: boolean }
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
  proof: { emailLinkSession: boolean },
): Promise<MyInviteStatus[]> {
  // Same rule as every other invitation: a password session, or an account whose address was never confirmed by a link, claims nothing.
  if (!proof.emailLinkSession) throw new TeamError("Open the sign-in link we sent to your email to continue.", 403, "invalid_email");
  const out: MyInviteStatus[] = [];
  const wallet = await deps.store.walletOfUser(user.id);
  for (const inv of await deps.store.invitesForEmail(user.email.trim().toLowerCase())) {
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
