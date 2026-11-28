// Decodes the payment inside a Squads vault transaction. It accepts exactly what createPaymentProposal builds
// (create-ATA-if-needed + one TransferChecked + optional memo) and REFUSES anything else, so a proposal that also
// moves SOL or calls another program can never be mistaken for a plain payment.
import { PublicKey } from "@solana/web3.js";
import { ASSOCIATED_TOKEN_PROGRAM_ID, TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync } from "@solana/spl-token";
import type { ProposalDetails } from "../port";
import { MEMO_PROGRAM_ID } from "./common";

export class UnsupportedProposalError extends Error {
  constructor(why: string) {
    super(`This proposal is not a plain payment: ${why}`);
    this.name = "UnsupportedProposalError";
  }
}

export interface CompiledMessageLike {
  accountKeys: PublicKey[];
  instructions: { programIdIndex: number; accountIndexes: ArrayLike<number>; data: ArrayLike<number> }[];
  addressTableLookups: unknown[];
}

export function decodePaymentDetails(message: CompiledMessageLike, vault: PublicKey, mint: PublicKey, decimals: number): ProposalDetails {
  if (message.addressTableLookups.length) throw new UnsupportedProposalError("it uses address lookup tables");
  const key = (i: number) => {
    const k = message.accountKeys[i];
    if (!k) throw new UnsupportedProposalError("it references an unknown account");
    return k;
  };
  let transfer: { source: PublicKey; mint: PublicKey; dest: PublicKey; authority: PublicKey; amount: bigint; decimals: number } | undefined;
  let create: { ata: PublicKey; owner: PublicKey; mint: PublicKey } | undefined;
  let memo: string | undefined;

  for (const ix of message.instructions) {
    const program = key(ix.programIdIndex);
    const data = Buffer.from(Uint8Array.from(ix.data));
    const accts = Array.from(ix.accountIndexes).map(key);
    if (program.equals(TOKEN_PROGRAM_ID)) {
      if (data[0] !== 12 || data.length !== 10 || accts.length < 4) throw new UnsupportedProposalError("it calls the token program with something other than TransferChecked");
      if (transfer) throw new UnsupportedProposalError("it contains more than one transfer");
      transfer = { source: accts[0], mint: accts[1], dest: accts[2], authority: accts[3], amount: data.readBigUInt64LE(1), decimals: data[9] };
    } else if (program.equals(ASSOCIATED_TOKEN_PROGRAM_ID)) {
      if (!(data.length === 0 || (data.length === 1 && (data[0] === 0 || data[0] === 1))) || accts.length < 4) throw new UnsupportedProposalError("it calls the associated-token program with something unexpected");
      if (create) throw new UnsupportedProposalError("it creates more than one token account");
      create = { ata: accts[1], owner: accts[2], mint: accts[3] };
    } else if (program.equals(MEMO_PROGRAM_ID)) {
      if (memo !== undefined) throw new UnsupportedProposalError("it has more than one memo");
      memo = data.toString("utf8");
    } else {
      throw new UnsupportedProposalError(`it calls another program (${program.toBase58()})`);
    }
  }

  if (!transfer) throw new UnsupportedProposalError("it has no token transfer");
  if (!transfer.mint.equals(mint)) throw new UnsupportedProposalError("it moves a different token");
  if (transfer.decimals !== decimals) throw new UnsupportedProposalError("the token decimals do not match");
  if (!transfer.authority.equals(vault)) throw new UnsupportedProposalError("the transfer is not signed by the treasury vault");
  if (!transfer.source.equals(getAssociatedTokenAddressSync(mint, vault, true))) throw new UnsupportedProposalError("the tokens do not come from the treasury's token account");
  if (!create || !create.ata.equals(transfer.dest) || !create.mint.equals(mint)) {
    throw new UnsupportedProposalError("the recipient cannot be determined (no matching token-account creation)");
  }
  if (!getAssociatedTokenAddressSync(mint, create.owner).equals(transfer.dest)) throw new UnsupportedProposalError("the destination is not the recipient's associated token account");

  return { to: create.owner.toBase58(), amountUnits: transfer.amount.toString(), assetId: mint.toBase58(), ...(memo !== undefined ? { memo } : {}) };
}
