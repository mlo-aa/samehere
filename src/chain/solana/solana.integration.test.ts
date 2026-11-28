// OPTIONAL integration test: runs the shared chain contract against the real Solana adapter on devnet.
// Off by default (needs funded test keys in .keys/ and the C0 mint). Run with:
//   RUN_DEVNET_INTEGRATION=1 pnpm vitest run src/chain/solana
import fs from "node:fs";
import path from "node:path";
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction, sendAndConfirmTransaction } from "@solana/web3.js";
import { getAssociatedTokenAddressSync, transfer } from "@solana/spl-token";
import { describe } from "vitest";
import type { ChainSigner, PaymentRequest, ProposalRef, TreasuryRef, WalletPort } from "../port";
import { runChainContract, type ContractHarness } from "../testing/contract";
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
  const fund = async (to: PublicKey, sol: number) => {
    const tx = new Transaction().add(SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: to, lamports: Math.round(sol * LAMPORTS_PER_SOL) }));
    await sendAndConfirmTransaction(connection, tx, [payer]);
  };
  // Creating a treasury or a proposal costs rent: top the creator up lazily to keep the payer's SOL low.
  const topUp = async (address: string) => {
    const pk = new PublicKey(address);
    if ((await connection.getBalance(pk)) < 0.04 * LAMPORTS_PER_SOL) await fund(pk, 0.035);
  };
  const real = new SolanaSigner(connection);
  const signer: ChainSigner = {
    chain: "solana",
    createTreasury: async (i, w) => { await topUp(w.address); return real.createTreasury(i, w); },
    createPaymentProposal: async (t: TreasuryRef, r: PaymentRequest, w: WalletPort) => { await topUp(w.address); return real.createPaymentProposal(t, r, w); },
    approve: (t, p: ProposalRef, w) => real.approve(t, p, w),
    reject: (t, p: ProposalRef, w) => real.reject(t, p, w),
    execute: (t, p: ProposalRef, w) => real.execute(t, p, w),
  };
  return {
    reader: new SolanaReader(connection, "devnet"),
    signer,
    asset: { code: "USDC", id: mint.toBase58(), decimals: 6 },
    newWallet: async () => { const kp = Keypair.generate(); created.push(kp); await fund(kp.publicKey, 0.006); return new KeypairWallet(kp); },
    newAddress: async () => Keypair.generate().publicKey.toBase58(), // fresh wallet: has no token account yet
    // Give back the SOL the test wallets did not spend, so a full run costs ~0.03 SOL per treasury, not ~0.1.
    teardown: async () => {
      for (const kp of created) {
        const bal = await connection.getBalance(kp.publicKey);
        if (bal <= 10_000) continue;
        const tx = new Transaction().add(SystemProgram.transfer({ fromPubkey: kp.publicKey, toPubkey: payer.publicKey, lamports: bal - 5_000 }));
        await sendAndConfirmTransaction(connection, tx, [kp]).catch(() => undefined);
      }
    },
    deposit: async (t, amountUnits) => {
      const vaultAta = getAssociatedTokenAddressSync(mint, new PublicKey(t.treasuryAddress), true);
      return { signature: await transfer(connection, payer, payerAta, vaultAta, payer, BigInt(amountUnits)) };
    },
  };
}

describe.skipIf(!RUN)("Solana devnet integration", () => {
  runChainContract("SolanaReader + SolanaSigner (devnet, Squads v4)", makeHarness, { timeoutMs: 90_000 });
});
