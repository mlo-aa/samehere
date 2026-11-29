// OPTIONAL integration test: runs the shared chain contract against the real Solana adapter on devnet.
// Off by default (needs funded test keys in .keys/ and the C0 mint). Run with:
//   RUN_DEVNET_INTEGRATION=1 pnpm vitest run src/chain/solana
import fs from "node:fs";
import path from "node:path";
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction } from "@solana/web3.js";
import { createTransferInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import nacl from "tweetnacl";
import { describe } from "vitest";
import type { ChainSigner, PaymentRequest, ProposalRef, TreasuryRef, WalletPort } from "../port";
import { runChainContract, type ContractHarness } from "../testing/contract";
import { confirmSignature, withRetry } from "./common";
import { SolanaReader } from "./reader";
import { SolanaSigner } from "./signer";

const RUN = process.env.RUN_DEVNET_INTEGRATION === "1";
const RPC = process.env.NEXT_PUBLIC_SOLANA_RPC_URL || "https://api.devnet.solana.com";
const KEYS = path.resolve(process.cwd(), ".keys");

const loadKey = (name: string) =>
  Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(path.join(KEYS, `${name}.json`), "utf8")) as number[]));

class KeypairWallet implements WalletPort {
  readonly address: string;
  constructor(readonly keypair: Keypair) { this.address = keypair.publicKey.toBase58(); }
  async signMessage(message: Uint8Array) {
    return nacl.sign.detached(message, this.keypair.secretKey);
  }
  async signTransaction(tx: unknown) {
    (tx as Transaction).partialSign(this.keypair);
    return tx;
  }
}

async function makeHarness(): Promise<ContractHarness> {
  const connection = new Connection(RPC, "confirmed");
  const payer = loadKey("payer");
  const state = JSON.parse(fs.readFileSync(path.join(KEYS, "c0-state.json"), "utf8")) as { mint: string };
  const mint = new PublicKey(state.mint);
  const payerAta = getAssociatedTokenAddressSync(mint, payer.publicKey);

  const created: Keypair[] = [];
  /** Signs with the given keypairs, sends and waits by polling (no websockets). */
  const send = async (tx: Transaction, signers: Keypair[]) => {
    const { blockhash, lastValidBlockHeight } = await withRetry(() => connection.getLatestBlockhash("confirmed"));
    tx.feePayer = signers[0].publicKey;
    tx.recentBlockhash = blockhash;
    tx.sign(...signers);
    const sig = await withRetry(() => connection.sendRawTransaction(tx.serialize()));
    await confirmSignature(connection, sig, lastValidBlockHeight);
    return sig;
  };
  const fund = async (to: PublicKey, sol: number) => {
    const tx = new Transaction().add(SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: to, lamports: Math.round(sol * LAMPORTS_PER_SOL) }));
    await send(tx, [payer]);
  };
  // Creating a treasury or a proposal costs rent: top the creator up lazily to keep the payer's SOL low.
  const topUp = async (address: string, minSol: number, topSol: number) => {
    const pk = new PublicKey(address);
    if ((await withRetry(() => connection.getBalance(pk))) < minSol * LAMPORTS_PER_SOL) await fund(pk, topSol);
  };
  // Give leftover SOL back to the payer (small parallel batches; skip leftovers not worth the fee).
  const sweep = async () => {
    const batch = created.splice(0, created.length);
    for (let i = 0; i < batch.length; i += 6) {
      await Promise.all(batch.slice(i, i + 6).map(async (kp) => {
        const bal = await withRetry(() => connection.getBalance(kp.publicKey));
        if (bal < 3_000_000) return;
        const tx = new Transaction().add(SystemProgram.transfer({ fromPubkey: kp.publicKey, toPubkey: payer.publicKey, lamports: bal - 5_000 }));
        await send(tx, [kp]).catch(() => undefined);
      }));
    }
  };
  const real = new SolanaSigner(connection);
  const signer: ChainSigner = {
    chain: "solana",
    createTreasury: async (i, w) => { await topUp(w.address, 0.026, 0.026); return real.createTreasury(i, w); },
    createPaymentProposal: async (t: TreasuryRef, r: PaymentRequest, w: WalletPort) => { await topUp(w.address, 0.01, 0.012); return real.createPaymentProposal(t, r, w); },
    approve: (t, p: ProposalRef, w) => real.approve(t, p, w),
    reject: (t, p: ProposalRef, w) => real.reject(t, p, w),
    execute: (t, p: ProposalRef, w) => real.execute(t, p, w),
    addMember: async (t, i, w) => { await topUp(w.address, 0.01, 0.012); return real.addMember(t, i, w); },
  };
  return {
    reader: new SolanaReader(connection, "devnet"),
    signer,
    asset: { code: "USDC", id: mint.toBase58(), decimals: 6 },
    newWallet: async () => { const kp = Keypair.generate(); created.push(kp); await fund(kp.publicKey, 0.003); return new KeypairWallet(kp); },
    newAddress: async () => Keypair.generate().publicKey.toBase58(), // fresh wallet: has no token account yet
    // Give back the SOL the test wallets did not spend, so a full run costs ~0.03 SOL per treasury, not ~0.1.
    afterEach: sweep,
    teardown: sweep,
    deposit: async (t, amountUnits) => {
      const vaultAta = getAssociatedTokenAddressSync(mint, new PublicKey(t.treasuryAddress), true);
      return { signature: await send(new Transaction().add(createTransferInstruction(payerAta, vaultAta, payer.publicKey, BigInt(amountUnits))), [payer]) };
    },
  };
}

describe.skipIf(!RUN)("Solana devnet integration", () => {
  runChainContract("SolanaReader + SolanaSigner (devnet, Squads v4)", makeHarness, { timeoutMs: 90_000 });
});
