// A person's samehere account is tied to ONE wallet (user_wallets). If the wallet service now gives them another address (a new Pollar account, a
// reset test account), the old link can be replaced, but only while the old wallet holds nothing: if it is a member of a shared account ON THE CHAIN,
// replacing it would cut the person off from that account, so the answer is "use the original wallet account".
import type { ChainReader } from "@/chain/port";

export interface RelinkDeps {
  /** The shared accounts this person (or this wallet) is connected to in our database: members rows and admin invitations. */
  orgsOf(userId: string, wallet: string): Promise<{ multisigRef: string; chain: "solana" | "stellar" }[]>;
  reader(chain: "solana" | "stellar"): ChainReader;
}
export type RelinkVerdict = "free" | "member" | "unknown";

/** "member": the old wallet is on the chain's member list of some shared account. "unknown": the chain could not be read (fail closed). */
export async function relinkVerdict(deps: RelinkDeps, userId: string, oldWallet: string): Promise<RelinkVerdict> {
  const orgs = await deps.orgsOf(userId, oldWallet);
  for (const o of orgs) {
    try {
      const { members } = await deps.reader(o.chain).getTreasuryConfig(o.multisigRef);
      if (members.includes(oldWallet)) return "member";
    } catch { return "unknown"; }
  }
  return "free";
}
