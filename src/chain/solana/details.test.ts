import { Keypair, PublicKey, SystemProgram, TransactionInstruction } from "@solana/web3.js";
import { TOKEN_PROGRAM_ID, createAssociatedTokenAccountIdempotentInstruction, createTransferCheckedInstruction, createTransferInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { describe, expect, it } from "vitest";
import { memoInstruction } from "./common";
import { UnsupportedProposalError, decodePaymentDetails, type CompiledMessageLike } from "./details";

const k = () => Keypair.generate().publicKey;
const vault = k(), mint = k(), to = k();
const vaultAta = getAssociatedTokenAddressSync(mint, vault, true);
const toAta = getAssociatedTokenAddressSync(mint, to);
const HASH = "a".repeat(64);

function compile(ixs: TransactionInstruction[], lookups: unknown[] = []): CompiledMessageLike {
  const keys: PublicKey[] = [];
  const idx = (p: PublicKey) => { let i = keys.findIndex((x) => x.equals(p)); if (i < 0) { keys.push(p); i = keys.length - 1; } return i; };
  return { accountKeys: keys, instructions: ixs.map((ix) => ({ programIdIndex: idx(ix.programId), accountIndexes: ix.keys.map((m) => idx(m.pubkey)), data: Array.from(ix.data) })), addressTableLookups: lookups };
}
// The same three instructions SolanaSigner.createPaymentProposal puts in a proposal.
const create = () => createAssociatedTokenAccountIdempotentInstruction(vault, toAta, to, mint);
const transfer = (amount = 1_000_000n, dest = toAta, dec = 6, mintKey = mint) => createTransferCheckedInstruction(vaultAta, mintKey, dest, vault, amount, dec, [], TOKEN_PROGRAM_ID);
const decode = (ixs: TransactionInstruction[], lookups: unknown[] = []) => decodePaymentDetails(compile(ixs, lookups), vault, mint, 6);
const refuses = (ixs: TransactionInstruction[], lookups: unknown[] = []) => { try { decode(ixs, lookups); return "decoded"; } catch (e) { return e instanceof UnsupportedProposalError ? "refused" : `other:${(e as Error).message}`; } };

describe("decodePaymentDetails: accepts exactly the proposals this app creates", () => {
  it("reads recipient, amount, asset and memo", () => {
    expect(decode([create(), transfer(1_234_567n), memoInstruction(HASH)])).toEqual({ to: to.toBase58(), amountUnits: "1234567", assetId: mint.toBase58(), memo: HASH });
  });
  it("memo is optional", () => {
    const d = decode([create(), transfer()]);
    expect(d.memo).toBeUndefined();
    expect(d.amountUnits).toBe("1000000");
  });
  it("handles amounts beyond 2^53 exactly", () => {
    expect(decode([create(), transfer(18446744073709551615n)]).amountUnits).toBe("18446744073709551615");
  });
});

describe("decodePaymentDetails: refuses anything that is not one plain payment", () => {
  it("a hidden SOL transfer next to a matching token transfer", () => {
    const drain = SystemProgram.transfer({ fromPubkey: vault, toPubkey: k(), lamports: 5_000_000_000 });
    expect(refuses([create(), transfer(), drain])).toBe("refused");
  });
  it("a call to any other program", () => {
    const other = new TransactionInstruction({ programId: k(), keys: [{ pubkey: vault, isSigner: true, isWritable: true }], data: Buffer.from([1, 2, 3]) });
    expect(refuses([create(), transfer(), other])).toBe("refused");
  });
  it("two transfers (one to the expected recipient and one to somebody else)", () => {
    const other = k();
    expect(refuses([create(), transfer(), transfer(5n, getAssociatedTokenAddressSync(mint, other))])).toBe("refused");
  });
  it("another token instruction than TransferChecked (a plain Transfer, or an approve/burn-like data)", () => {
    expect(refuses([create(), createTransferInstruction(vaultAta, toAta, vault, 5n)])).toBe("refused");
    expect(refuses([create(), new TransactionInstruction({ programId: TOKEN_PROGRAM_ID, keys: transfer().keys, data: Buffer.from([4, 1, 0, 0, 0, 0, 0, 0, 0, 6]) })])).toBe("refused");
  });
  it("a different token, wrong decimals, not signed by the vault, or not from the treasury's account", () => {
    expect(refuses([create(), transfer(5n, toAta, 6, k())])).toBe("refused");
    expect(refuses([create(), transfer(5n, toAta, 9)])).toBe("refused");
    expect(refuses([create(), createTransferCheckedInstruction(vaultAta, mint, toAta, k(), 5n, 6, [], TOKEN_PROGRAM_ID)])).toBe("refused");
    expect(refuses([create(), createTransferCheckedInstruction(getAssociatedTokenAddressSync(mint, k()), mint, toAta, vault, 5n, 6, [], TOKEN_PROGRAM_ID)])).toBe("refused");
  });
  it("a destination whose owner cannot be determined or does not match", () => {
    expect(refuses([transfer()])).toBe("refused"); // no create-ATA instruction naming the owner
    const lie = createAssociatedTokenAccountIdempotentInstruction(vault, toAta, k(), mint); // claims another owner for that account
    expect(refuses([lie, transfer()])).toBe("refused");
  });
  it("address lookup tables, two memos, or nothing at all", () => {
    expect(refuses([create(), transfer()], [{}])).toBe("refused");
    expect(refuses([create(), transfer(), memoInstruction("a"), memoInstruction("b")])).toBe("refused");
    expect(refuses([])).toBe("refused");
  });
});
