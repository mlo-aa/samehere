// Authorization for sensitive actions: the app role in the database is never enough on its own.
// The admin's proven wallet must STILL be a member of the multisig on the chain, checked on every action.
import type { ChainReader } from "@/chain/port";

export class ForbiddenError extends Error {
  readonly status = 403;
  constructor(message: string) {
    super(message);
    this.name = "ForbiddenError";
  }
}
export class ChainUnavailableError extends Error {
  readonly status = 502;
  constructor() {
    super("Could not read the multisig from the chain. Try again in a moment.");
    this.name = "ChainUnavailableError";
  }
}

export interface MemberRow { role: string; wallet: string | null; wallet_verified_at: string | null }

/** Fails closed: if the chain cannot be read, the action is refused. */
export async function assertOnChainAdmin(reader: ChainReader, org: { multisig_ref: string }, member: MemberRow | null): Promise<{ wallet: string }> {
  if (!member) throw new ForbiddenError("You are not a member of this organization");
  if (member.role !== "admin") throw new ForbiddenError("Only administrators can do this");
  if (!member.wallet || !member.wallet_verified_at) throw new ForbiddenError("Your wallet has not been verified");
  let cfg;
  try {
    cfg = await reader.getTreasuryConfig(org.multisig_ref);
  } catch {
    throw new ChainUnavailableError();
  }
  if (!cfg.members.includes(member.wallet)) throw new ForbiddenError("Your wallet is no longer a member of this organization's multisig");
  return { wallet: member.wallet };
}
