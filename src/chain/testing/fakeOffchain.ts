import type {
  AssetRef, ChainReader, ChainSigner, IncomingTransfer, PaymentRequest, ProposalRef, ProposalState,
  ProposalDetails, TreasuryConfig, TreasuryRef, Units, VerifiedPayment, WalletPort,
} from "../port";
import { assertTeamChange } from "@/domain/readiness";
import { assertPositiveUnits, assertTreasuryInput, fakeVerify, isFakeAddress, nextId, rejectionCutoff, signWith } from "./common";

interface Vote { signer: string; vote: "approve" | "reject"; signature: string }
interface Pending { to: string; amount: bigint; memo?: string; votes: Vote[]; executeSignature?: string }
interface Settled { multisigRef: string; to: string; amount: bigint; memo?: string; blockTime: number; signers: string[] }
interface Treasury { ref: TreasuryRef; balance: bigint; transfers: IncomingTransfer[]; pending: Map<string, Pending>; nextIndex: number }

/**
 * Stellar-style model: signatures are collected OFF the chain (in the app's own store) until the threshold
 * is reached; only then a single transaction carrying all the signatures is submitted. The chain knows
 * nothing about a proposal before it is executed.
 */
export class FakeOffchainSigAdapter implements ChainReader, ChainSigner {
  readonly chain = "stellar" as const;
  private treasuries = new Map<string, Treasury>();
  private settled = new Map<string, Settled>();

  deposit(t: TreasuryRef, amountUnits: Units, fromAddress: string | null = null): { signature: string } {
    const tr = this.get(t);
    const amount = assertPositiveUnits(amountUnits);
    const signature = nextId("depOff");
    tr.balance += amount;
    tr.transfers.unshift({ signature, amountUnits, fromAddress, blockTime: Math.floor(Date.now() / 1000) });
    return { signature };
  }

  validateAddress = isFakeAddress;
  async verifyMessageSignature(address: string, message: Uint8Array, signature: Uint8Array): Promise<boolean> {
    return fakeVerify(address, message, signature);
  }
  explorerUrl(kind: "tx" | "address", value: string) { return `https://fake-offchain.test/${kind}/${value}`; }

  async getTreasuryConfig(multisigRef: string): Promise<TreasuryConfig> {
    const tr = this.treasuries.get(multisigRef);
    if (!tr) throw new Error(`Unknown treasury ${multisigRef}`);
    return { members: [...tr.ref.members], threshold: tr.ref.threshold, treasuryAddress: tr.ref.treasuryAddress };
  }

  async getTreasuryBalance(t: TreasuryRef): Promise<Units> { return this.get(t).balance.toString(); }

  async listIncomingTransfers(t: TreasuryRef, opts: { untilSignature?: string; beforeSignature?: string; limit?: number } = {}): Promise<IncomingTransfer[]> {
    let list = [...this.get(t).transfers];
    if (opts.beforeSignature) {
      const b = list.findIndex((x) => x.signature === opts.beforeSignature);
      if (b >= 0) list = list.slice(b + 1);
    }
    if (opts.untilSignature) {
      const i = list.findIndex((x) => x.signature === opts.untilSignature);
      if (i >= 0) list = list.slice(0, i);
    }
    return opts.limit !== undefined ? list.slice(0, opts.limit) : list;
  }

  async getProposalState(t: TreasuryRef, p: ProposalRef): Promise<ProposalState> {
    const pr = this.pending(this.get(t), p);
    const approvals = pr.votes.filter((v) => v.vote === "approve").map((v) => v.signer);
    const rejections = pr.votes.filter((v) => v.vote === "reject").map((v) => v.signer);
    let status: ProposalState["status"] = "activa";
    if (pr.executeSignature) status = "ejecutada";
    else if (rejections.length >= rejectionCutoff(t)) status = "rechazada";
    else if (approvals.length >= t.threshold) status = "aprobada";
    return { status, approvals, rejections, threshold: t.threshold, ...(pr.executeSignature ? { executeSignature: pr.executeSignature } : {}) };
  }

  async getProposalDetails(t: TreasuryRef, p: ProposalRef): Promise<ProposalDetails> {
    const pr = this.pending(this.get(t), p);
    return { to: pr.to, amountUnits: pr.amount.toString(), assetId: t.asset.id, ...(pr.memo !== undefined ? { memo: pr.memo } : {}) };
  }

  async verifyPayment(t: TreasuryRef, req: PaymentRequest, signature: string): Promise<VerifiedPayment> {
    const pay = this.settled.get(signature);
    if (!pay || pay.multisigRef !== t.multisigRef) return { ok: false, reason: "transaction not found", signature };
    if (new Set(pay.signers).size < t.threshold) return { ok: false, reason: "not enough signatures on the transaction", signature };
    if (pay.to !== req.to) return { ok: false, reason: "recipient mismatch", signature };
    if (pay.amount.toString() !== req.amountUnits) return { ok: false, reason: "amount mismatch", signature };
    if (req.memo !== undefined && pay.memo !== req.memo) return { ok: false, reason: "memo mismatch", signature };
    return { ok: true, signature, paidUnits: pay.amount.toString(), to: pay.to, blockTime: pay.blockTime };
  }

  async createTreasury(input: { members: string[]; threshold: number; asset: AssetRef }, wallet: WalletPort): Promise<TreasuryRef> {
    assertTreasuryInput(input, this.validateAddress);
    await signWith(wallet, "createTreasury", { members: input.members });
    const id = nextId("FkOffAcct");
    const ref: TreasuryRef = {
      chain: "stellar", multisigRef: id, treasuryAddress: id,
      asset: input.asset, threshold: input.threshold, members: [...input.members],
    };
    this.treasuries.set(id, { ref, balance: 0n, transfers: [], pending: new Map(), nextIndex: 1 });
    return ref;
  }

  async addMember(t: TreasuryRef, input: { member?: string; newThreshold?: number; declared: { threshold: number; members: number } }, wallet: WalletPort): Promise<{ members: string[]; threshold: number }> {
    const tr = this.get(t);
    const signer = await signWith(wallet, "addMember", { input });
    this.requireMember(tr, signer);
    if (tr.ref.threshold !== 1) throw new Error("Changing the team needs the approvals of the team once the threshold is above 1");
    assertTeamChange(input.declared, { members: tr.ref.members.length, threshold: tr.ref.threshold }, input);
    if (input.member !== undefined) {
      if (!this.validateAddress(input.member)) throw new Error(`Invalid member address ${input.member}`);
      if (tr.ref.members.includes(input.member)) throw new Error("That wallet is already a member");
    }
    const count = tr.ref.members.length + (input.member !== undefined ? 1 : 0);
    const threshold = input.newThreshold ?? tr.ref.threshold;
    if (!Number.isInteger(threshold) || threshold < 1 || threshold > count) throw new Error("Invalid threshold");
    if (input.member !== undefined) tr.ref.members = [...tr.ref.members, input.member];
    tr.ref.threshold = threshold;
    return { members: [...tr.ref.members], threshold };
  }

  async createPaymentProposal(t: TreasuryRef, req: PaymentRequest, wallet: WalletPort): Promise<ProposalRef> {
    const tr = this.get(t);
    this.requireMember(tr, await signWith(wallet, "createPaymentProposal", { req }));
    const amount = assertPositiveUnits(req.amountUnits);
    if (!this.validateAddress(req.to)) throw new Error(`Invalid recipient address ${req.to}`);
    const index = String(tr.nextIndex++);
    tr.pending.set(index, { to: req.to, amount, memo: req.memo, votes: [] });
    return { chainRef: index, payload: { memo: req.memo } };
  }

  async approve(t: TreasuryRef, p: ProposalRef, wallet: WalletPort): Promise<void> {
    await this.cast(t, p, wallet, "approve");
  }
  async reject(t: TreasuryRef, p: ProposalRef, wallet: WalletPort): Promise<void> {
    await this.cast(t, p, wallet, "reject");
  }

  async execute(t: TreasuryRef, p: ProposalRef, wallet: WalletPort): Promise<{ signature: string }> {
    const tr = this.get(t);
    const pr = this.pending(tr, p);
    this.requireMember(tr, await signWith(wallet, "execute", { p }));
    const state = await this.getProposalState(t, p);
    if (state.status !== "aprobada") throw new Error(`Cannot execute a proposal in status ${state.status}`);
    if (tr.balance < pr.amount) throw new Error("Insufficient treasury balance");
    tr.balance -= pr.amount;
    const signature = nextId("exOff");
    this.settled.set(signature, {
      multisigRef: t.multisigRef, to: pr.to, amount: pr.amount, memo: pr.memo,
      blockTime: Math.floor(Date.now() / 1000), signers: state.approvals,
    });
    pr.executeSignature = signature;
    return { signature };
  }

  private async cast(t: TreasuryRef, p: ProposalRef, wallet: WalletPort, vote: Vote["vote"]) {
    const tr = this.get(t);
    const pr = this.pending(tr, p);
    const who = await signWith(wallet, vote, { p });
    this.requireMember(tr, who);
    const state = await this.getProposalState(t, p);
    if (state.status !== "activa") throw new Error(`Cannot vote on a proposal in status ${state.status}`);
    if (pr.votes.some((v) => v.signer === who)) throw new Error(`${who} already voted`);
    pr.votes.push({ signer: who, vote, signature: nextId("sig") });
  }
  private get(t: TreasuryRef): Treasury {
    const tr = this.treasuries.get(t.multisigRef);
    if (!tr) throw new Error(`Unknown treasury ${t.multisigRef}`);
    return tr;
  }
  private pending(tr: Treasury, p: ProposalRef): Pending {
    const pr = tr.pending.get(p.chainRef);
    if (!pr) throw new Error(`Unknown proposal ${p.chainRef}`);
    return pr;
  }
  private requireMember(tr: Treasury, address: string) {
    if (!tr.ref.members.includes(address)) throw new Error(`${address} is not a member of this treasury`);
  }
}
