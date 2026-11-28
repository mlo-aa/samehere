// verifyPayment of the REAL Solana adapter, fed with simulated confirmed transactions (no network).
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import type { TreasuryRef } from "../port";
import { SQUADS_PROGRAM_ID } from "./common";
import { SolanaReader } from "./reader";

const k = () => Keypair.generate().publicKey;
const multisigKey = k(), vault = k(), mint = k(), recipient = k(), other = k();
const t: TreasuryRef = { chain: "solana", multisigRef: multisigKey.toBase58(), treasuryAddress: vault.toBase58(), asset: { code: "USDC", id: mint.toBase58(), decimals: 6 }, threshold: 2, members: [] };
const HASH = "a".repeat(64);
const bal = (owner: PublicKey, amount: bigint, m = mint) => ({ accountIndex: 1, mint: m.toBase58(), owner: owner.toBase58(), uiTokenAmount: { amount: amount.toString(), decimals: 6 } });

type Over = Partial<{ err: unknown; keys: PublicKey[]; pre: unknown[]; post: unknown[]; logs: string[] | null; none: boolean }>;
function reader(over: Over = {}) {
  const tx = over.none ? null : {
    blockTime: 1_700_000_000,
    transaction: { message: { accountKeys: (over.keys ?? [multisigKey, SQUADS_PROGRAM_ID, vault]).map((pubkey) => ({ pubkey })) } },
    meta: {
      err: over.err ?? null,
      preTokenBalances: over.pre ?? [bal(vault, 5_000_000n), bal(recipient, 0n)],
      postTokenBalances: over.post ?? [bal(vault, 4_000_000n), bal(recipient, 1_000_000n)],
      logMessages: over.logs === undefined ? [`Program log: Memo (len 64): "${HASH}"`] : over.logs,
    },
  };
  return new SolanaReader({ getParsedTransaction: async () => tx } as unknown as Connection, "devnet");
}
const req = (over: Partial<{ to: string; amountUnits: string; memo?: string }> = {}) => ({ to: recipient.toBase58(), amountUnits: "1000000", memo: HASH, ...over });
const verify = (r: SolanaReader, q = req()) => r.verifyPayment(t, q, "SIG");

describe("SolanaReader.verifyPayment (simulated transactions)", () => {
  it("accepts a successful payment: right token, amount, recipient, vault and memo", async () => {
    expect(await verify(reader())).toMatchObject({ ok: true, paidUnits: "1000000", to: recipient.toBase58(), signature: "SIG", blockTime: 1_700_000_000 });
  });
  it("REJECTS a transaction that failed on-chain, even if the balances look right", async () => {
    const v = await verify(reader({ err: { InstructionError: [0, "Custom"] } }));
    expect(v.ok).toBe(false);
    expect(v.reason).toMatch(/failed/);
  });
  it("REJECTS a different amount (the recipient received less, or more)", async () => {
    const less = await verify(reader({ post: [bal(vault, 4_500_000n), bal(recipient, 500_000n)] }));
    expect(less).toMatchObject({ ok: false });
    expect(less.reason).toMatch(/amount mismatch/);
    expect((await verify(reader({ post: [bal(vault, 3_000_000n), bal(recipient, 2_000_000n)] }))).ok).toBe(false);
    expect((await verify(reader(), req({ amountUnits: "1000001" }))).ok).toBe(false);
  });
  it("REJECTS when the vault did not lose exactly that amount (money came from somewhere else)", async () => {
    const v = await verify(reader({ post: [bal(vault, 5_000_000n), bal(recipient, 1_000_000n)] }));
    expect(v.ok).toBe(false);
    expect(v.reason).toMatch(/vault/);
  });
  it("REJECTS a payment to someone else, and a different token", async () => {
    expect((await verify(reader(), req({ to: other.toBase58() }))).ok).toBe(false);
    const wrongToken = reader({ pre: [bal(vault, 5_000_000n, other), bal(recipient, 0n, other)], post: [bal(vault, 4_000_000n, other), bal(recipient, 1_000_000n, other)] });
    expect((await verify(wrongToken)).ok).toBe(false);
  });
  it("REJECTS a transaction that does not involve this multisig (someone else's payment)", async () => {
    const v = await verify(reader({ keys: [k(), SQUADS_PROGRAM_ID, vault] }));
    expect(v.ok).toBe(false);
    expect(v.reason).toMatch(/multisig/);
    expect((await verify(reader({ keys: [multisigKey, k(), vault] }))).ok).toBe(false);
  });
  it("checks the memo: missing or different memo is rejected, no memo requested is not checked", async () => {
    expect((await verify(reader({ logs: [] }))).reason).toMatch(/memo/);
    expect((await verify(reader({ logs: null }))).ok).toBe(false);
    expect((await verify(reader({ logs: [`Program log: Memo (len 64): "${"b".repeat(64)}"`] }))).ok).toBe(false);
    expect((await verify(reader({ logs: [] }), req({ memo: undefined }))).ok).toBe(true);
  });
  it("does not accept a transaction the cluster does not know, and never throws", async () => {
    expect(await verify(reader({ none: true }))).toMatchObject({ ok: false });
    const boom = new SolanaReader({ getParsedTransaction: async () => { throw new Error("rpc exploded"); } } as unknown as Connection);
    expect(await verify(boom)).toMatchObject({ ok: false });
  });
});
