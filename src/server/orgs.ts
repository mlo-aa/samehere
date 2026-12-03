// Server-side checks for registering an organization. Pure TS: talks to the chain only through ChainReader.
import type { AssetRef, ChainReader } from "@/chain/port";

export class OrgVerificationError extends Error {
  constructor(message: string, readonly code: "invalid_input" | "not_found" | "not_a_member" | "bad_config") {
    super(message);
    this.name = "OrgVerificationError";
  }
}

/** "full": the multisig already has the whole team. "later": only the creator for now; admins 2 and 3 join by email afterwards. */
export type TeamMode = "full" | "later";
export interface NewOrgInput { name: string; displayName: string; multisigRef: string; wallet: string; asset: AssetRef; team?: TeamMode; chain?: "solana" | "stellar" }
export interface VerifiedOrg { treasuryAddress: string; members: string[]; threshold: number }

/**
 * The client only tells us WHICH multisig and WHICH wallet. Everything that matters (members, threshold,
 * deposit address) is read from the chain here, and the connected wallet must be one of the on-chain members.
 */
export async function verifyNewOrganization(reader: ChainReader, input: NewOrgInput): Promise<VerifiedOrg> {
  if (!input.name.trim() || !input.displayName.trim()) throw new OrgVerificationError("Name and display name are required", "invalid_input");
  if (!reader.validateAddress(input.multisigRef)) throw new OrgVerificationError("Invalid multisig address", "invalid_input");
  if (!reader.validateAddress(input.wallet)) throw new OrgVerificationError("Invalid wallet address", "invalid_input");
  // Solana: the asset is a mint address. Stellar: "CODE-ISSUER" (the issuer is a G address).
  const assetOk = input.chain === "stellar" ? /^[A-Za-z0-9]{1,12}-G[A-Z2-7]{55}$/.test(input.asset.id) && reader.validateAddress(input.asset.id.split("-")[1]) : reader.validateAddress(input.asset.id);
  if (!assetOk) throw new OrgVerificationError("Invalid asset id", "invalid_input");
  if (!Number.isInteger(input.asset.decimals) || input.asset.decimals < 0 || input.asset.decimals > 18) {
    throw new OrgVerificationError("Invalid asset decimals", "invalid_input");
  }

  let cfg;
  try {
    cfg = await reader.getTreasuryConfig(input.multisigRef);
  } catch {
    throw new OrgVerificationError("That multisig does not exist on-chain (yet). Wait a few seconds and try again.", "not_found");
  }
  if (input.team === "later") {
    // The creator alone, threshold 1: exactly the state the team-building flow starts from. Anything else is not that flow.
    if (cfg.members.length !== 1 || cfg.threshold !== 1) {
      throw new OrgVerificationError("To add admins later, the shared account must start with only your wallet and one approval", "bad_config");
    }
  } else if (cfg.members.length < 3 || cfg.threshold < 2 || cfg.threshold > cfg.members.length) {
    // "full" means the whole declared team (2 of 3) is already there: the organization declares 2 of 3 and payments need it.
    throw new OrgVerificationError("The multisig must already have at least 3 members and ask for at least 2 approvals", "bad_config");
  }
  if (!cfg.members.includes(input.wallet)) {
    throw new OrgVerificationError("Your wallet is not a member of this multisig", "not_a_member");
  }
  return cfg;
}
