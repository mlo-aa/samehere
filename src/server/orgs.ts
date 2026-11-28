// Server-side checks for registering an organization. Pure TS: talks to the chain only through ChainReader.
import type { AssetRef, ChainReader } from "@/chain/port";

export class OrgVerificationError extends Error {
  constructor(message: string, readonly code: "invalid_input" | "not_found" | "not_a_member" | "bad_config") {
    super(message);
    this.name = "OrgVerificationError";
  }
}

export interface NewOrgInput { name: string; displayName: string; multisigRef: string; wallet: string; asset: AssetRef }
export interface VerifiedOrg { treasuryAddress: string; members: string[]; threshold: number }

/**
 * The client only tells us WHICH multisig and WHICH wallet. Everything that matters (members, threshold,
 * deposit address) is read from the chain here, and the connected wallet must be one of the on-chain members.
 */
export async function verifyNewOrganization(reader: ChainReader, input: NewOrgInput): Promise<VerifiedOrg> {
  if (!input.name.trim() || !input.displayName.trim()) throw new OrgVerificationError("Name and display name are required", "invalid_input");
  if (!reader.validateAddress(input.multisigRef)) throw new OrgVerificationError("Invalid multisig address", "invalid_input");
  if (!reader.validateAddress(input.wallet)) throw new OrgVerificationError("Invalid wallet address", "invalid_input");
  if (!reader.validateAddress(input.asset.id)) throw new OrgVerificationError("Invalid asset id", "invalid_input");
  if (!Number.isInteger(input.asset.decimals) || input.asset.decimals < 0 || input.asset.decimals > 18) {
    throw new OrgVerificationError("Invalid asset decimals", "invalid_input");
  }

  let cfg;
  try {
    cfg = await reader.getTreasuryConfig(input.multisigRef);
  } catch {
    throw new OrgVerificationError("That multisig does not exist on-chain (yet). Wait a few seconds and try again.", "not_found");
  }
  if (cfg.members.length < 2 || cfg.threshold < 1 || cfg.threshold > cfg.members.length) {
    throw new OrgVerificationError("The multisig must have at least 2 members and a valid threshold", "bad_config");
  }
  if (!cfg.members.includes(input.wallet)) {
    throw new OrgVerificationError("Your wallet is not a member of this multisig", "not_a_member");
  }
  return cfg;
}
