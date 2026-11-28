import { Keypair, PublicKey, SystemProgram, Transaction } from "@solana/web3.js";
import { createSolanaSigner } from "@/chain/solana";
import { confirmSignature, withRetry } from "@/chain/solana/common";
import type { TreasuryRef } from "@/chain/port";
import type { DemoChain } from "@/server/demo/plan";
import { RPC_URL, connection, loadKey, readState } from "../_lib";
import { walletOf } from "./approval";

/** Real devnet chain for the seed: a new 2-of-3 Squads multisig with the three test admin keys of .keys/. */
export function realDemoChain(): DemoChain & { ensureFunds(): Promise<void> } {
  const keys = Object.fromEntries((["admin-a", "admin-b", "admin-c", "recipient"] as const).map((k) => [k, loadKey(k)]));
  const address = (k: "admin-a" | "admin-b" | "admin-c" | "recipient") => keys[k].publicKey.toBase58();
  const payer = loadKey("payer");
  const mint = readState().mint;
  if (!mint) throw new Error("No test token yet: run `pnpm tsx scripts/create-test-token.ts` first");

  async function topUp(to: PublicKey, minLamports: number, sendLamports: number) {
    if ((await withRetry(() => connection.getBalance(to))) >= minLamports) return;
    const { blockhash, lastValidBlockHeight } = await withRetry(() => connection.getLatestBlockhash("confirmed"));
    const t = new Transaction({ feePayer: payer.publicKey, blockhash, lastValidBlockHeight }).add(SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: to, lamports: sendLamports }));
    t.sign(payer);
    await confirmSignature(connection, await withRetry(() => connection.sendRawTransaction(t.serialize())), lastValidBlockHeight);
  }
  return {
    address,
    ensureFunds: async () => {
      await topUp(keys["admin-a"].publicKey, 0.05e9, 0.05e9);   // creates the multisig (rent) and pays for the setup
      for (const k of ["admin-b", "admin-c"] as const) await topUp(keys[k].publicKey, 0.01e9, 0.01e9); // fees for voting and executing
    },
    createTreasury: async (): Promise<TreasuryRef> => {
      const signer = createSolanaSigner({ rpcUrl: RPC_URL, cluster: "devnet" });
      return signer.createTreasury({ members: (["admin-a", "admin-b", "admin-c"] as const).map(address), threshold: 2, asset: { code: "USDC", id: mint, decimals: 6 } }, walletOf(keys["admin-a"] as Keypair));
    },
  };
}
