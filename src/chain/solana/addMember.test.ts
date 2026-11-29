import * as multisig from "@sqds/multisig";
import { Keypair, PublicKey, type Connection, type TransactionInstruction } from "@solana/web3.js";
import { describe, expect, it, vi } from "vitest";
import type { WalletPort } from "../port";
import { SQUADS_PROGRAM_ID, signAndSend } from "./common";
import { SolanaSigner } from "./signer";

const key = () => Keypair.generate().publicKey;
const D = { threshold: 2, members: 3 };
const asset = { code: "USDC", id: key().toBase58(), decimals: 6 };

/** A fake RPC that serves one multisig account and records what is sent. After the send it serves the state we say it ends in. */
function rpc(initial: { members: PublicKey[]; threshold: number; transactionIndex?: number }, after?: { members: PublicKey[]; threshold: number }) {
  const [pda] = multisig.getMultisigPda({ createKey: key() });
  const state = { ...initial };
  const accountFor = (s: { members: PublicKey[]; threshold: number }) => {
    const ms = multisig.accounts.Multisig.fromArgs({
      configAuthority: PublicKey.default, threshold: s.threshold, timeLock: 0, transactionIndex: BigInt(initial.transactionIndex ?? 0),
      staleTransactionIndex: 0n, rentCollector: null, bump: 255, createKey: key(),
      members: s.members.map((k) => ({ key: k, permissions: { mask: 7 } })),
    } as never);
    const [data] = ms.serialize();
    return { data, executable: false, lamports: 1, owner: SQUADS_PROGRAM_ID };
  };
  let sent = false;
  const connection = {
    getAccountInfo: vi.fn(async () => accountFor(sent && after ? after : state)),
    getLatestBlockhash: vi.fn(async () => ({ blockhash: "11111111111111111111111111111111", lastValidBlockHeight: 100 })),
    getSignatureStatuses: vi.fn(async () => ({ value: [{ confirmationStatus: "confirmed", err: null }] })),
    getBlockHeight: vi.fn(async () => 1),
  } as unknown as Connection;
  return { connection, pda, markSent: () => { sent = true; } };
}

function embeddedWallet(address: PublicKey, onSend: () => void) {
  const calls: TransactionInstruction[][] = [];
  const wallet: WalletPort = {
    address: address.toBase58(),
    signTransaction: async () => { throw new Error("raw signatures are not available"); },
    signMessage: async () => { throw new Error("not available"); },
    sendInstructions: async (ix) => { calls.push(ix as TransactionInstruction[]); onSend(); return "5".repeat(88); },
  };
  return { wallet, calls };
}

describe("SolanaSigner.addMember (Squads config transaction)", () => {
  it("sends create + propose + approve + execute as ONE call, adding the member and raising the threshold", async () => {
    const [a, b, c] = [key(), key(), key()];
    const r = rpc({ members: [a, b], threshold: 1 }, { members: [a, b, c], threshold: 2 });
    const { wallet, calls } = embeddedWallet(a, r.markSent);
    const out = await new SolanaSigner(r.connection).addMember({ chain: "solana", multisigRef: r.pda.toBase58(), treasuryAddress: key().toBase58(), asset, threshold: 1, members: [] }, { member: c.toBase58(), newThreshold: 2, declared: D }, wallet);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toHaveLength(4);
    for (const ix of calls[0]) expect(ix.programId.equals(SQUADS_PROGRAM_ID)).toBe(true);
    // the member that signs is the only signer of every instruction
    for (const ix of calls[0]) expect(ix.keys.filter((k) => k.isSigner).every((k) => k.pubkey.equals(a))).toBe(true);
    expect(out).toEqual({ members: [a, b, c].map((k) => k.toBase58()), threshold: 2 });
  });

  it("refuses when the account already asks for more than one approval, for non-members, duplicates and bad thresholds", async () => {
    const [a, b, c] = [key(), key(), key()];
    const t = (r: ReturnType<typeof rpc>) => ({ chain: "solana" as const, multisigRef: r.pda.toBase58(), treasuryAddress: key().toBase58(), asset, threshold: 1, members: [] });
    const at2 = rpc({ members: [a, b, c], threshold: 2 });
    await expect(new SolanaSigner(at2.connection).addMember(t(at2), { member: key().toBase58(), declared: D }, embeddedWallet(a, () => {}).wallet)).rejects.toThrow(/more than one approval/);
    const solo = rpc({ members: [a], threshold: 1 });
    const s = new SolanaSigner(solo.connection);
    await expect(s.addMember(t(solo), { member: b.toBase58(), declared: D }, embeddedWallet(c, () => {}).wallet)).rejects.toThrow(/not a member/);
    await expect(s.addMember(t(solo), { member: a.toBase58(), declared: D }, embeddedWallet(a, () => {}).wallet)).rejects.toThrow(/already a member/);
    await expect(s.addMember(t(solo), { member: b.toBase58(), newThreshold: 3, declared: D }, embeddedWallet(a, () => {}).wallet)).rejects.toThrow(/Threshold/);
    await expect(s.addMember(t(solo), { member: "nope!", declared: D }, embeddedWallet(a, () => {}).wallet)).rejects.toThrow(/Invalid/);
  });

  it("an embedded wallet cannot co-sign with a key we generate (a new account's create key)", async () => {
    const a = key();
    const r = rpc({ members: [a], threshold: 1 });
    const { wallet, calls } = embeddedWallet(a, () => {});
    await expect(signAndSend(r.connection, wallet, [], [Keypair.generate()])).rejects.toThrow(/Phantom/);
    expect(calls).toHaveLength(0);
  });

  it("refuses an old plan: filling the last seat without the declared threshold, or a seat beyond the declared team", async () => {
    const [a, b, c, d] = [key(), key(), key(), key()];
    const t = (r: ReturnType<typeof rpc>) => ({ chain: "solana" as const, multisigRef: r.pda.toBase58(), treasuryAddress: key().toBase58(), asset, threshold: 1, members: [] });
    const two = rpc({ members: [a, b], threshold: 1 });
    await expect(new SolanaSigner(two.connection).addMember(t(two), { member: c.toBase58(), declared: D }, embeddedWallet(a, () => {}).wallet)).rejects.toThrow(/declared threshold/);
    const full = rpc({ members: [a, b, c], threshold: 1 });
    await expect(new SolanaSigner(full.connection).addMember(t(full), { member: d.toBase58(), newThreshold: 2, declared: D }, embeddedWallet(a, () => {}).wallet)).rejects.toThrow(/no free seat/);
  });

  it("finishes a stuck setup with ONE ChangeThreshold and no new member", async () => {
    const [a, b, c] = [key(), key(), key()];
    const r = rpc({ members: [a, b, c], threshold: 1 }, { members: [a, b, c], threshold: 2 });
    const { wallet, calls } = embeddedWallet(a, r.markSent);
    const out = await new SolanaSigner(r.connection).addMember({ chain: "solana", multisigRef: r.pda.toBase58(), treasuryAddress: key().toBase58(), asset, threshold: 1, members: [] }, { newThreshold: 2, declared: D }, wallet);
    expect(calls[0]).toHaveLength(4);
    expect(out.threshold).toBe(2);
    expect(out.members).toHaveLength(3);
  });
});
