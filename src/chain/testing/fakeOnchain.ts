import type {
  AssetRef, ChainReader, ChainSigner, IncomingTransfer, PaymentRequest, ProposalRef, ProposalState,
  ProposalDetails, TreasuryConfig, TreasuryRef, Units, VerifiedPayment, WalletPort,
} from "../port";
import { assertTeamChange } from "@/domain/readiness";
import { assertPositiveUnits, assertTreasuryInput, fakeVerify, isFakeAddress, nextId, rejectionCutoff, signWith } from "./common";

interface FakeProposal {
  to: string; amount: bigint; memo?: string;
  approvals: string[]; rejections: string[];
  status: ProposalState["status"]; executeSignature?: string;
}
interface FakeTreasury {
  ref: TreasuryRef; balance: bigint; transfers: IncomingTransfer[];
  proposals: Map<string, FakeProposal>; nextIndex: number;
}
interface FakePayment { multisigRef: string; to: string; amount: bigint; memo?: string; blockTime: number }

/**
 * Squads-style model: approvals live ON the chain (in the proposal account), so anyone can read them
 * and execute only needs the threshold already recorded on-chain.
 */
export class FakeOnchainAdapter implements ChainReader, ChainSigner {
  readonly chain = "solana" as const;
  private treasuries = new Map<string, FakeTreasury>();
  private payments = new Map<string, FakePayment>();

  // ---- test hook: money arriving at the treasury from outside
  deposit(t: TreasuryRef, amountUnits: Units, fromAddress: string | null = null): { signature: string } {
    const tr = this.get(t);
    const amount = assertPositiveUnits(amountUnits);
    const signature = nextId("depOn");
    tr.balance += amount;
    tr.transfers.unshift({ signature, amountUnits, fromAddress, blockTime: Math.floor(Date.now() / 1000) });
    return { signature };
  }

  // ---- ChainReader
  validateAddress = isFakeAddress;
  async verifyMessageSignature(address: string, message: Uint8Array, signature: Uint8Array): Promise<boolean> {
    return fakeVerify(address, message, signature);
  }
  explorerUrl(kind: "tx" | "address", value: string) { return `https://fake-onchain.test/${kind}/${value}`; }

  async getTreasuryConfig(multisigRef: string): Promise<TreasuryConfig> {
    const tr = this.treasuries.get(multisigRef);
    if (!tr) throw new Error(`Unknown treasury ${multisigRef}`);
    return { members: [...tr.ref.members], threshold: tr.ref.threshold, treasuryAddress: tr.ref.treasuryAddress };
  }

  async getTreasuryBalance(t: TreasuryRef): Promise<Units> { return this.get(t).balance.toString(); }

  async listIncomingTransfers(t: TreasuryRef, opts: { untilSignature?: string; beforeSignature?: string; limit?: number } = {}): Promise<IncomingTransfer[]> {
    let list = [...this.get(t).transfers]; // newest first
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
    const pr = this.proposal(this.get(t), p);
    return {
      status: pr.status, approvals: [...pr.approvals], rejections: [...pr.rejections],
      threshold: t.threshold, ...(pr.executeSignature ? { executeSignature: pr.executeSignature } : {}),
    };
  }

  async getProposalDetails(t: TreasuryRef, p: ProposalRef): Promise<ProposalDetails> {
    const pr = this.proposal(this.get(t), p);
    return { to: pr.to, amountUnits: pr.amount.toString(), assetId: t.asset.id, ...(pr.memo !== undefined ? { memo: pr.memo } : {}) };
  }

  async verifyPayment(t: TreasuryRef, req: PaymentRequest, signature: string): Promise<VerifiedPayment> {
    const pay = this.payments.get(signature);
    if (!pay || pay.multisigRef !== t.multisigRef) return { ok: false, reason: "transaction not found", signature };
    if (pay.to !== req.to) return { ok: false, reason: "recipient mismatch", signature };
    if (pay.amount.toString() !== req.amountUnits) return { ok: false, reason: "amount mismatch", signature };
    if (req.memo !== undefined && pay.memo !== req.memo) return { ok: false, reason: "memo mismatch", signature };
    return { ok: true, signature, paidUnits: pay.amount.toString(), to: pay.to, blockTime: pay.blockTime };
  }

  // ---- ChainSigner
  async createTreasury(input: { members: string[]; threshold: number; asset: AssetRef }, wallet: WalletPort): Promise<TreasuryRef> {
    assertTreasuryInput(input, this.validateAddress);
    await signWith(wallet, "createTreasury", { members: input.members });
    const id = nextId("FkOnMs");
    const ref: TreasuryRef = {
      chain: "solana", multisigRef: id, treasuryAddress: nextId("FkOnVault"),
      asset: input.asset, threshold: input.threshold, members: [...input.members],
    };
    this.treasuries.set(id, { ref, balance: 0n, transfers: [], proposals: new Map(), nextIndex: 1 });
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
    const creator = await signWith(wallet, "createPaymentProposal", { req });
    this.requireMember(tr, creator);
    const amount = assertPositiveUnits(req.amountUnits);
    if (!this.validateAddress(req.to)) throw new Error(`Invalid recipient address ${req.to}`);
    const index = String(tr.nextIndex++);
    tr.proposals.set(index, { to: req.to, amount, memo: req.memo, approvals: [], rejections: [], status: "activa" });
    return { chainRef: index, payload: { memo: req.memo } };
  }

  async approve(t: TreasuryRef, p: ProposalRef, wallet: WalletPort): Promise<void> {
    const tr = this.get(t);
    const pr = this.proposal(tr, p);
    const who = await signWith(wallet, "approve", { p });
    this.vote(tr, pr, who);
    pr.approvals.push(who);
    if (pr.approvals.length >= t.threshold) pr.status = "aprobada";
  }

  async reject(t: TreasuryRef, p: ProposalRef, wallet: WalletPort): Promise<void> {
    const tr = this.get(t);
    const pr = this.proposal(tr, p);
    const who = await signWith(wallet, "reject", { p });
    this.vote(tr, pr, who);
    pr.rejections.push(who);
    if (pr.rejections.length >= rejectionCutoff(t)) pr.status = "rechazada";
  }

  async execute(t: TreasuryRef, p: ProposalRef, wallet: WalletPort): Promise<{ signature: string }> {
    const tr = this.get(t);
    const pr = this.proposal(tr, p);
    const who = await signWith(wallet, "execute", { p });
    this.requireMember(tr, who);
    if (pr.status !== "aprobada") throw new Error(`Cannot execute a proposal in status ${pr.status}`);
    if (tr.balance < pr.amount) throw new Error("Insufficient treasury balance");
    tr.balance -= pr.amount;
    const signature = nextId("exOn");
    this.payments.set(signature, { multisigRef: t.multisigRef, to: pr.to, amount: pr.amount, memo: pr.memo, blockTime: Math.floor(Date.now() / 1000) });
    pr.status = "ejecutada";
    pr.executeSignature = signature;
    return { signature };
  }

  // ---- internals
  private get(t: TreasuryRef): FakeTreasury {
    const tr = this.treasuries.get(t.multisigRef);
    if (!tr) throw new Error(`Unknown treasury ${t.multisigRef}`);
    return tr;
  }
  private proposal(tr: FakeTreasury, p: ProposalRef): FakeProposal {
    const pr = tr.proposals.get(p.chainRef);
    if (!pr) throw new Error(`Unknown proposal ${p.chainRef}`);
    return pr;
  }
  private requireMember(tr: FakeTreasury, address: string) {
    if (!tr.ref.members.includes(address)) throw new Error(`${address} is not a member of this treasury`);
  }
  private vote(tr: FakeTreasury, pr: FakeProposal, who: string) {
    this.requireMember(tr, who);
    if (pr.status !== "activa") throw new Error(`Cannot vote on a proposal in status ${pr.status}`);
    if (pr.approvals.includes(who) || pr.rejections.includes(who)) throw new Error(`${who} already voted`);
  }
}
