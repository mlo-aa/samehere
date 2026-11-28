import * as multisig from "@sqds/multisig";
import { Connection, PublicKey, type ParsedTransactionWithMeta } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import nacl from "tweetnacl";
import type {
  ChainReader, IncomingTransfer, PaymentRequest, ProposalDetails, ProposalRef, ProposalState, TreasuryConfig, TreasuryRef, Units, VerifiedPayment,
} from "../port";
import { SQUADS_PROGRAM_ID, pk, toTransactionIndex, withRetry, type Cluster } from "./common";
import { UnsupportedProposalError, decodePaymentDetails } from "./details";

type TokenBal = NonNullable<NonNullable<ParsedTransactionWithMeta["meta"]>["preTokenBalances"]>[number];

/** Net token change per owner for one mint, in minimum units. */
function tokenDeltas(tx: ParsedTransactionWithMeta, mint: string): Map<string, bigint> {
  const out = new Map<string, bigint>();
  const add = (b: TokenBal, sign: 1n | -1n) => {
    if (b.mint !== mint || !b.owner) return;
    out.set(b.owner, (out.get(b.owner) ?? 0n) + sign * BigInt(b.uiTokenAmount.amount));
  };
  for (const b of tx.meta?.postTokenBalances ?? []) add(b, 1n);
  for (const b of tx.meta?.preTokenBalances ?? []) add(b, -1n);
  return out;
}

export class SolanaReader implements ChainReader {
  readonly chain = "solana" as const;
  constructor(private readonly connection: Connection, private readonly cluster: Cluster = "devnet") {}

  validateAddress(address: string): boolean {
    try {
      return new PublicKey(address).toBase58() === address;
    } catch {
      return false;
    }
  }

  async verifyMessageSignature(address: string, message: Uint8Array, signature: Uint8Array): Promise<boolean> {
    try {
      if (signature.length !== nacl.sign.signatureLength) return false;
      return nacl.sign.detached.verify(message, signature, new PublicKey(address).toBytes());
    } catch {
      return false;
    }
  }

  explorerUrl(kind: "tx" | "address", value: string): string {
    const q = this.cluster === "mainnet-beta" ? "" : `?cluster=${this.cluster}`;
    return `https://explorer.solana.com/${kind}/${value}${q}`;
  }

  private vaultAta(t: TreasuryRef): PublicKey {
    return getAssociatedTokenAddressSync(pk(t.asset.id, "mint"), pk(t.treasuryAddress, "vault"), true);
  }

  async getTreasuryConfig(multisigRef: string): Promise<TreasuryConfig> {
    const multisigPda = pk(multisigRef, "multisig");
    const ms = await withRetry(() => multisig.accounts.Multisig.fromAccountAddress(this.connection, multisigPda, "confirmed"));
    const [vault] = multisig.getVaultPda({ multisigPda, index: 0 });
    return { members: ms.members.map((m) => m.key.toBase58()), threshold: ms.threshold, treasuryAddress: vault.toBase58() };
  }

  async getTreasuryBalance(t: TreasuryRef): Promise<Units> {
    try {
      return (await withRetry(() => this.connection.getTokenAccountBalance(this.vaultAta(t), "confirmed"))).value.amount;
    } catch {
      return "0"; // token account not created yet
    }
  }

  async listIncomingTransfers(t: TreasuryRef, opts: { untilSignature?: string; beforeSignature?: string; limit?: number } = {}): Promise<IncomingTransfer[]> {
    const vaultAta = this.vaultAta(t);
    const sigs = await withRetry(() => this.connection.getSignaturesForAddress(vaultAta, { until: opts.untilSignature, before: opts.beforeSignature, limit: opts.limit }, "confirmed"));
    const out: IncomingTransfer[] = [];
    for (const s of sigs) {
      if (s.err) continue;
      const tx = await withRetry(() => this.connection.getParsedTransaction(s.signature, { commitment: "confirmed", maxSupportedTransactionVersion: 0 }));
      if (!tx || tx.meta?.err) continue;
      const deltas = tokenDeltas(tx, t.asset.id);
      const received = deltas.get(t.treasuryAddress) ?? 0n;
      if (received <= 0n) continue;
      const sender = [...deltas.entries()].find(([owner, d]) => owner !== t.treasuryAddress && d < 0n)?.[0] ?? null;
      out.push({ signature: s.signature, amountUnits: received.toString(), fromAddress: sender, blockTime: tx.blockTime ?? s.blockTime ?? null });
    }
    return out;
  }

  async getProposalState(t: TreasuryRef, p: ProposalRef): Promise<ProposalState> {
    const multisigPda = pk(t.multisigRef, "multisig");
    const index = toTransactionIndex(p.chainRef);
    const [proposalPda] = multisig.getProposalPda({ multisigPda, transactionIndex: index });
    const proposal = await withRetry(() => multisig.accounts.Proposal.fromAccountAddress(this.connection, proposalPda, "confirmed"));
    const kind = proposal.status.__kind;
    const status: ProposalState["status"] =
      kind === "Executed" ? "ejecutada" : kind === "Approved" || kind === "Executing" ? "aprobada"
      : kind === "Rejected" || kind === "Cancelled" ? "rechazada" : "activa";
    const state: ProposalState = {
      status, approvals: proposal.approved.map((k) => k.toBase58()), rejections: proposal.rejected.map((k) => k.toBase58()),
      threshold: t.threshold,
    };
    if (status === "ejecutada") {
      // The execute signature is not stored in the proposal: the newest successful tx touching the vault transaction account.
      const [txPda] = multisig.getTransactionPda({ multisigPda, index });
      const sigs = await withRetry(() => this.connection.getSignaturesForAddress(txPda, { limit: 5 }, "confirmed"));
      const exec = sigs.find((s) => !s.err);
      if (exec) state.executeSignature = exec.signature;
    }
    return state;
  }

  async getProposalDetails(t: TreasuryRef, p: ProposalRef): Promise<ProposalDetails> {
    const multisigPda = pk(t.multisigRef, "multisig");
    const [txPda] = multisig.getTransactionPda({ multisigPda, index: toTransactionIndex(p.chainRef) });
    const vt = await withRetry(() => multisig.accounts.VaultTransaction.fromAccountAddress(this.connection, txPda, "confirmed"));
    const [vault] = multisig.getVaultPda({ multisigPda, index: 0 });
    if (!vt.multisig.equals(multisigPda)) throw new UnsupportedProposalError("it belongs to another multisig");
    if (vt.vaultIndex !== 0 || vault.toBase58() !== t.treasuryAddress) {
      throw new UnsupportedProposalError("it spends from a vault that is not the treasury");
    }
    return decodePaymentDetails(vt.message, vault, pk(t.asset.id, "mint"), t.asset.decimals);
  }

  async verifyPayment(t: TreasuryRef, req: PaymentRequest, signature: string): Promise<VerifiedPayment> {
    const fail = (reason: string): VerifiedPayment => ({ ok: false, reason, signature });
    try {
      const tx = await withRetry(() => this.connection.getParsedTransaction(signature, { commitment: "confirmed", maxSupportedTransactionVersion: 0 }));
      if (!tx) return fail("transaction not found at confirmed commitment");
      if (tx.meta?.err) return fail("transaction failed on-chain");
      const keys = tx.transaction.message.accountKeys.map((k) => k.pubkey.toBase58());
      if (!keys.includes(t.multisigRef) || !keys.includes(SQUADS_PROGRAM_ID.toBase58())) {
        return fail("transaction does not belong to this multisig");
      }
      const deltas = tokenDeltas(tx, t.asset.id);
      const toDelta = deltas.get(req.to) ?? 0n;
      const vaultDelta = deltas.get(t.treasuryAddress) ?? 0n;
      const amount = BigInt(req.amountUnits);
      if (toDelta !== amount) return fail(`amount mismatch: recipient received ${toDelta}, expected ${amount}`);
      if (vaultDelta !== -amount) return fail(`vault balance changed by ${vaultDelta}, expected ${-amount}`);
      if (req.memo !== undefined) {
        const logs = tx.meta?.logMessages ?? [];
        const needle = `Memo (len ${Buffer.byteLength(req.memo, "utf8")}): ${JSON.stringify(req.memo)}`;
        if (!logs.some((l) => l.includes(needle))) return fail("memo mismatch: expected memo not found in the transaction");
      }
      return { ok: true, signature, paidUnits: toDelta.toString(), to: req.to, blockTime: tx.blockTime ?? undefined };
    } catch (e) {
      return fail(`verification error: ${(e as Error).message}`);
    }
  }
}
