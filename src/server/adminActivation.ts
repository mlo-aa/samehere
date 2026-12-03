// The invited person's side. They prove the mailbox (signed in by an email link), Pollar says which Solana wallet belongs to that
// verified email, and the CHAIN says whether that wallet is a member of the shared account. Only then do they become an admin.
// The wallet is never taken from the browser: it comes from Pollar's server API, so nobody can claim someone else's seat.
import type { ChainReader } from "@/chain/port";
import { TeamError } from "./adminTeam";
import type { PollarDirectory } from "./pollar";

export interface MyInvite { id: string; orgId: string; chain?: "solana" | "stellar"; multisigRef: string; wallet: string | null; addedOnChain: boolean }
export interface ActivationStore {
  invitesForEmail(email: string): Promise<MyInvite[]>;
  linkWallet(inviteId: string, wallet: string): Promise<void>;
  /** The service-only database function: sets role admin, the wallet and its verification, and consumes the invitation. */
  activate(orgId: string, wallet: string): Promise<void>;
}

export type MyInviteStatus =
  | { orgId: string; chain?: "solana" | "stellar"; stage: "active" }
  | { orgId: string; chain?: "solana" | "stellar"; stage: "needs_wallet" | "waiting_for_admin" | "wallet_service_unavailable" | "chain_unavailable"; wallet?: string };

export async function resolveMyInvites(
  deps: { directory: PollarDirectory | null; reader: ChainReader | ((chain: "solana" | "stellar") => ChainReader); store: ActivationStore },
  user: { email: string },
  proof: { emailLinkSession: boolean },
): Promise<MyInviteStatus[]> {
  // Same rule as every other invitation: a password session, or an account whose address was never confirmed by a link, claims nothing.
  if (!proof.emailLinkSession) throw new TeamError("Open the sign-in link we sent to your email to continue.", 403, "invalid_email");
  const out: MyInviteStatus[] = [];
  for (const inv of await deps.store.invitesForEmail(user.email.trim().toLowerCase())) {
    if (!deps.directory) { out.push({ orgId: inv.orgId, chain: inv.chain, stage: "wallet_service_unavailable" }); continue; }
    const found = await deps.directory.walletForEmail(inv.chain ?? "solana", user.email);
    if (found.status === "unavailable") { out.push({ orgId: inv.orgId, chain: inv.chain, stage: "wallet_service_unavailable" }); continue; }
    if (found.status === "not_found") { out.push({ orgId: inv.orgId, chain: inv.chain, stage: "needs_wallet" }); continue; }
    if (inv.wallet !== found.wallet) await deps.store.linkWallet(inv.id, found.wallet);
    let members: string[];
    try { members = (await (typeof deps.reader === "function" ? deps.reader(inv.chain ?? "solana") : deps.reader).getTreasuryConfig(inv.multisigRef)).members; } catch { out.push({ orgId: inv.orgId, chain: inv.chain, stage: "chain_unavailable", wallet: found.wallet }); continue; }
    if (!members.includes(found.wallet)) { out.push({ orgId: inv.orgId, chain: inv.chain, stage: "waiting_for_admin", wallet: found.wallet }); continue; }
    await deps.store.activate(inv.orgId, found.wallet);
    out.push({ orgId: inv.orgId, chain: inv.chain, stage: "active" });
  }
  return out;
}
