import * as multisig from "@sqds/multisig";
import { Connection, PublicKey, Transaction, TransactionInstruction } from "@solana/web3.js";
import type { WalletPort } from "../port";

export const SQUADS_PROGRAM_ID = multisig.PROGRAM_ID;
export const MEMO_PROGRAM_ID = new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");
/** SOL the vault keeps so it can pay rent for a recipient's token account created inside a proposal. */
export const VAULT_SOL_RESERVE_LAMPORTS = 10_000_000; // 0.01 SOL (measured in C0)

export type Cluster = "devnet" | "mainnet-beta";

export function pk(address: string, what = "address"): PublicKey {
  try {
    return new PublicKey(address);
  } catch {
    throw new Error(`Invalid Solana ${what}: ${address}`);
  }
}

/** SPL Memo instruction (no signers): the executed transaction logs the memo, so it can be verified later. */
export function memoInstruction(memo: string): TransactionInstruction {
  return new TransactionInstruction({ programId: MEMO_PROGRAM_ID, keys: [], data: Buffer.from(memo, "utf8") });
}

export function toTransactionIndex(chainRef: string): bigint {
  if (!/^[0-9]+$/.test(chainRef)) throw new Error(`Invalid proposal reference "${chainRef}"`);
  return BigInt(chainRef);
}

/** Builds a legacy transaction, has the wallet sign it, sends it and waits for confirmation. */
export async function signAndSend(
  connection: Connection,
  wallet: WalletPort,
  instructions: TransactionInstruction[],
  extraSigners: { publicKey: PublicKey; secretKey: Uint8Array }[] = [],
): Promise<string> {
  const feePayer = pk(wallet.address, "wallet");
  if (wallet.sendInstructions) {
    // Embedded wallet: it signs and submits itself, and cannot co-sign with keys we generated (such as a new multisig's createKey).
    if (extraSigners.length) throw new Error("This wallet cannot create a new shared account. Use a wallet extension such as Phantom for that step.");
    const { lastValidBlockHeight: lastValid } = await withRetry(() => connection.getLatestBlockhash("confirmed"));
    const sent = await wallet.sendInstructions(instructions);
    await confirmSignature(connection, sent, lastValid);
    return sent;
  }
  const { blockhash, lastValidBlockHeight } = await withRetry(() => connection.getLatestBlockhash("confirmed"));
  const tx = new Transaction({ feePayer, blockhash, lastValidBlockHeight }).add(...instructions);
  // Extra signers sign first; the wallet keeps existing signatures.
  if (extraSigners.length) tx.partialSign(...(extraSigners as never[]));
  const signed = (await wallet.signTransaction(tx)) as Transaction;
  const sig = await withRetry(() => connection.sendRawTransaction(signed.serialize(), { preflightCommitment: "confirmed" }));
  await confirmSignature(connection, sig, lastValidBlockHeight);
  return sig;
}

const isRateLimit = (e: unknown) => /429|too many requests|rate limit/i.test((e as Error)?.message ?? "");

/** Retries an RPC read when the (public) RPC answers 429. Other errors are thrown immediately. */
export async function withRetry<T>(fn: () => Promise<T>, tries = 6, baseMs = 700): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (i >= tries - 1 || !isRateLimit(e)) throw e;
      await new Promise((r) => setTimeout(r, baseMs * 2 ** i));
    }
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Waits until the signature is confirmed by polling getSignatureStatuses. Used instead of
 * Connection.confirmTransaction, whose background block-height watcher can leave unhandled
 * rejections when a public RPC answers 429.
 */
export async function confirmSignature(connection: Connection, signature: string, lastValidBlockHeight: number, timeoutMs = 90_000): Promise<void> {
  const start = Date.now();
  for (let i = 0; ; i++) {
    const st = (await withRetry(() => connection.getSignatureStatuses([signature]))).value[0];
    if (st?.err) throw new Error(`Transaction ${signature} failed: ${JSON.stringify(st.err)}`);
    if (st && (st.confirmationStatus === "confirmed" || st.confirmationStatus === "finalized")) return;
    if (Date.now() - start > timeoutMs) throw new Error(`Timed out waiting for ${signature}`);
    if (i % 4 === 3 && (await withRetry(() => connection.getBlockHeight("confirmed"))) > lastValidBlockHeight) {
      const again = (await withRetry(() => connection.getSignatureStatuses([signature]))).value[0];
      if (again && !again.err) return;
      throw new Error(`Transaction ${signature} expired: its blockhash is no longer valid`);
    }
    await sleep(900);
  }
}
