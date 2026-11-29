import { describe, expect, it } from "vitest";
import type { ChainReader, PaymentRequest, ProposalRef, TreasuryRef } from "@/chain/port";
import { FakeOnchainAdapter } from "@/chain/testing/fakeOnchain";
import { FakeOffchainSigAdapter } from "@/chain/testing/fakeOffchain";
import { FakeWallet } from "@/chain/testing/common";
import type { ExpenseStatus } from "@/domain/expense";
import { MemoryProposalStore } from "./memoryStores";
import { ProposalError, prepareProposal, registerProposal, syncProposal, verifyAndMarkPaid, type ExpenseRec, type Ledger } from "./proposals";

const TEAM = { threshold: 2, members: 3 };
const asset = { code: "USDC", id: "FakeMint1111", decimals: 6 };
const FUND = "fund-1", EXP = "exp-1";
const HASH = "a".repeat(64);
const RECIPIENT = "Recipient0001";

type Adapter = FakeOnchainAdapter | FakeOffchainSigAdapter;
async function setup(make: () => Adapter = () => new FakeOnchainAdapter(), opts: { balance?: string; budget?: string; amount?: string; reserve?: string } = {}) {
  const chain = make();
  const w = [new FakeWallet("Admin0Wallet1"), new FakeWallet("Admin1Wallet1"), new FakeWallet("Admin2Wallet1")];
  const treasury = await chain.createTreasury({ members: w.map((x) => x.address), threshold: 2, asset }, w[0]);
  if (opts.balance !== "0") chain.deposit(treasury, opts.balance ?? "5000000");
  const expense: ExpenseRec = { id: EXP, fundId: FUND, status: "solicitado", amountUnits: opts.amount ?? "1000000", payoutAddress: RECIPIENT, receiptSha256: HASH };
  const ledger = (over: Partial<Ledger> = {}, exp: ExpenseRec = expense): Ledger => ({
    incomes: [{ fundId: FUND, amountUnits: opts.budget ?? "3000000" }],
    expenses: [{ fundId: exp.fundId, status: exp.status, amountUnits: exp.amountUnits }],
    reserveUnits: opts.reserve ?? "0", ...over,
  });
  const store = new MemoryProposalStore();
  store.seed(EXP, "solicitado");
  const want: PaymentRequest = { to: RECIPIENT, amountUnits: expense.amountUnits, memo: HASH };
  return { chain, w, treasury, expense, ledger, store, want };
}
const code = (p: Promise<unknown>) => p.then(() => "ok", (e) => (e instanceof ProposalError ? e.code : `other:${(e as Error).message}`));

describe("prepareProposal: blocked when free money would be negative (-1 blocks, 0 and +1 allow)", () => {
  it("fund free = +1, 0 allow; -1 blocks", async () => {
    for (const [amount, ok] of [["999999", true], ["1000000", true], ["1000001", false]] as const) {
      const s = await setup(undefined, { budget: "1000000", amount, balance: "9000000" });
      const r = code(prepareProposal(s.chain, { treasury: s.treasury, expense: s.expense, ledger: s.ledger(), hasProposal: false, declared: TEAM }));
      expect(await r, `amount ${amount}`).toBe(ok ? "ok" : "liquidity");
    }
  });
  it("treasury free = +1, 0 allow; -1 blocks", async () => {
    for (const [balance, ok] of [["1000001", true], ["1000000", true], ["999999", false]] as const) {
      const s = await setup(undefined, { balance, budget: "9000000" });
      expect(await code(prepareProposal(s.chain, { treasury: s.treasury, expense: s.expense, ledger: s.ledger(), hasProposal: false, declared: TEAM })), `balance ${balance}`).toBe(ok ? "ok" : "liquidity");
    }
  });
  it("the reserve counts: balance 1000000 with a reserve of 1 blocks", async () => {
    const s = await setup(undefined, { balance: "1000000", reserve: "1", budget: "9000000" });
    expect(await code(prepareProposal(s.chain, { treasury: s.treasury, expense: s.expense, ledger: s.ledger(), hasProposal: false, declared: TEAM }))).toBe("liquidity");
  });
  it("other open requests of the organization reduce the treasury's free money", async () => {
    const s = await setup(undefined, { balance: "1500000", budget: "9000000" });
    const ledger = s.ledger({ expenses: [{ fundId: FUND, status: "solicitado", amountUnits: "1000000" }, { fundId: "other-fund", status: "aprobado", amountUnits: "500001" }] });
    try { await prepareProposal(s.chain, { treasury: s.treasury, expense: s.expense, ledger, hasProposal: false, declared: TEAM }); expect.unreachable(); }
    catch (e) { expect((e as ProposalError).details).toMatchObject({ reasons: ["treasury"], treasuryFreeUnits: "-1", fundFreeUnits: "8000000" }); }
  });
  it("returns exactly what must be paid: the expense's recipient, amount and receipt hash", async () => {
    const s = await setup();
    expect(await prepareProposal(s.chain, { treasury: s.treasury, expense: s.expense, ledger: s.ledger(), hasProposal: false, declared: TEAM })).toEqual(s.want);
  });
  it("refuses a request without receipt, not pending, or that already has a proposal", async () => {
    const s = await setup();
    const run = (expense: ExpenseRec, hasProposal = false) => code(prepareProposal(s.chain, { treasury: s.treasury, expense, ledger: s.ledger({}, expense), hasProposal, declared: TEAM }));
    expect(await run({ ...s.expense, receiptSha256: null })).toBe("no_receipt");
    expect(await run({ ...s.expense, status: "propuesto" })).toBe("not_pending");
    expect(await run(s.expense, true)).toBe("has_proposal");
  });
});

describe("registerProposal: the chain must say the proposal pays exactly what the request says", () => {
  async function proposeOnChain(s: Awaited<ReturnType<typeof setup>>, req: PaymentRequest = s.want): Promise<ProposalRef> {
    return s.chain.createPaymentProposal(s.treasury, req, s.w[0]);
  }
  const register = (s: Awaited<ReturnType<typeof setup>>, ref: ProposalRef) =>
    registerProposal({ reader: s.chain, store: s.store }, { treasury: s.treasury, expense: s.expense, ledger: s.ledger(), hasProposal: false, declared: TEAM, chainRef: ref.chainRef, createdBy: "member-1" });

  it("registers a matching proposal and moves the request to 'propuesto'", async () => {
    const s = await setup();
    await register(s, await proposeOnChain(s));
    expect(s.store.status.get(EXP)).toBe("propuesto");
  });
  it("REFUSES a proposal that pays a different recipient, amount or memo, or has no memo", async () => {
    for (const [name, req] of [
      ["recipient", { ...({ to: "Attacker0001", amountUnits: "1000000", memo: HASH }) }],
      ["amount", { to: RECIPIENT, amountUnits: "1000001", memo: HASH }],
      ["receipt memo", { to: RECIPIENT, amountUnits: "1000000", memo: "b".repeat(64) }],
      ["receipt memo (none)", { to: RECIPIENT, amountUnits: "1000000" }],
    ] as const) {
      const s = await setup();
      const ref = await proposeOnChain(s, req);
      expect(await code(register(s, ref)), name).toBe("mismatch");
      expect(s.store.status.get(EXP), name).toBe("solicitado"); // nothing was recorded
    }
  });
  it("refuses a proposal that does not exist on the chain, or one that is no longer active", async () => {
    const s = await setup();
    expect(await code(register(s, { chainRef: "999" }))).toBe("not_on_chain");
    const ref = await proposeOnChain(s);
    await s.chain.reject(s.treasury, ref, s.w[0]);
    await s.chain.reject(s.treasury, ref, s.w[1]);
    expect(await code(register(s, ref))).toBe("mismatch");
  });
  it("refuses a proposal the chain adapter says is not a plain payment (e.g. hidden extra instructions)", async () => {
    const s = await setup();
    const ref = await proposeOnChain(s);
    const hostile = Object.create(s.chain) as ChainReader;
    hostile.getProposalDetails = async () => { throw new Error("This proposal is not a plain payment: it calls another program"); };
    expect(await code(registerProposal({ reader: hostile, store: s.store }, { treasury: s.treasury, expense: s.expense, ledger: s.ledger(), hasProposal: false, declared: TEAM, chainRef: ref.chainRef, createdBy: "m" }))).toBe("not_on_chain");
    expect(s.store.status.get(EXP)).toBe("solicitado");
  });
  it("blocks again at registration if the liquidity vanished meanwhile", async () => {
    const s = await setup(undefined, { budget: "999999" });
    expect(await code(register(s, await proposeOnChain(s)))).toBe("liquidity");
  });
  it("one on-chain proposal cannot back two requests", async () => {
    const s = await setup();
    const ref = await proposeOnChain(s);
    await register(s, ref);
    s.store.seed("exp-2", "solicitado");
    const second: ExpenseRec = { ...s.expense, id: "exp-2" };
    const r = registerProposal({ reader: s.chain, store: s.store }, { treasury: s.treasury, expense: second, ledger: s.ledger({}, second), hasProposal: false, declared: TEAM, chainRef: ref.chainRef, createdBy: "m" });
    expect(await code(r)).toBe("duplicate");
  });
});

describe.each([
  ["Squads-style (approvals on chain)", () => new FakeOnchainAdapter()],
  ["Stellar-style (signatures off chain)", () => new FakeOffchainSigAdapter()],
] as const)("approvals, execution and verification: %s", (_n, make) => {
  async function proposed() {
    const s = await setup(make);
    const ref = await s.chain.createPaymentProposal(s.treasury, s.want, s.w[0]);
    await registerProposal({ reader: s.chain, store: s.store }, { treasury: s.treasury, expense: s.expense, ledger: s.ledger(), hasProposal: false, declared: TEAM, chainRef: ref.chainRef, createdBy: "m" });
    const exp = (status: ExpenseStatus = s.store.status.get(EXP)!): ExpenseRec => ({ ...s.expense, status });
    const sync = (clientSignature?: string, e: ExpenseRec = exp()) => syncProposal({ reader: s.chain, store: s.store }, { treasury: s.treasury, expense: e, proposal: ref, declared: TEAM, clientSignature });
    return { ...s, ref, exp, sync };
  }

  it("with 1 approval the request is still 'propuesto' and cannot be executed; with 2 it is 'aprobado' and can", async () => {
    const p = await proposed();
    await p.chain.approve(p.treasury, p.ref, p.w[0]);
    expect(await p.sync()).toMatchObject({ expense: "propuesto", chain: "activa" });
    await expect(p.chain.execute(p.treasury, p.ref, p.w[0])).rejects.toThrow();
    await p.chain.approve(p.treasury, p.ref, p.w[1]);
    expect(await p.sync()).toMatchObject({ expense: "aprobado", chain: "aprobada" });
    const { signature } = await p.chain.execute(p.treasury, p.ref, p.w[0]);
    expect(signature).toBeTruthy();
  });

  it("an executed and verified payment becomes 'pagado' with its signature and verification time", async () => {
    const p = await proposed();
    await p.chain.approve(p.treasury, p.ref, p.w[0]);
    await p.chain.approve(p.treasury, p.ref, p.w[1]);
    await p.sync();
    const { signature } = await p.chain.execute(p.treasury, p.ref, p.w[2]);
    const r = await p.sync();
    expect(r).toMatchObject({ expense: "pagado", paid: { paid: true, signature } });
    expect(p.store.status.get(EXP)).toBe("pagado");
    expect(p.store.proposals.get(EXP)).toMatchObject({ status: "ejecutada", executeSignature: signature });
    expect(p.store.proposals.get(EXP)?.verifiedAt).toBeInstanceOf(Date);
    expect(await p.chain.getTreasuryBalance(p.treasury)).toBe("4000000");
  });

  it("two rejections reject the request", async () => {
    const p = await proposed();
    await p.chain.reject(p.treasury, p.ref, p.w[0]);
    await p.chain.reject(p.treasury, p.ref, p.w[1]);
    expect(await p.sync()).toMatchObject({ expense: "rechazado", chain: "rechazada" });
  });

  it("syncing again after it is paid changes nothing", async () => {
    const p = await proposed();
    await p.chain.approve(p.treasury, p.ref, p.w[0]);
    await p.chain.approve(p.treasury, p.ref, p.w[1]);
    await p.sync();
    await p.chain.execute(p.treasury, p.ref, p.w[0]);
    await p.sync();
    expect(await p.sync()).toMatchObject({ expense: "pagado" });
    expect(p.store.paidSignatures.size).toBe(1);
  });

  it("a FAILED transaction does not mark the request as paid", async () => {
    const p = await proposed();
    await p.chain.approve(p.treasury, p.ref, p.w[0]);
    await p.chain.approve(p.treasury, p.ref, p.w[1]);
    await p.sync();
    const { signature } = await p.chain.execute(p.treasury, p.ref, p.w[0]);
    const failing = Object.create(p.chain) as ChainReader;
    failing.verifyPayment = async (_t, _r, sig) => ({ ok: false, reason: "transaction failed on-chain", signature: sig });
    const r = await syncProposal({ reader: failing, store: p.store }, { treasury: p.treasury, expense: p.exp(), proposal: p.ref, declared: TEAM });
    expect(r.paid).toEqual({ paid: false, reason: "transaction failed on-chain" });
    expect(p.store.status.get(EXP)).toBe("aprobado"); // still an open obligation
    expect(p.store.failures).toEqual([{ expenseId: EXP, reason: "transaction failed on-chain", signature }]);
    expect(p.store.paidSignatures.size).toBe(0);
  });

  it("a payment of a DIFFERENT AMOUNT does not mark the request as paid", async () => {
    const p = await proposed();
    await p.chain.approve(p.treasury, p.ref, p.w[0]);
    await p.chain.approve(p.treasury, p.ref, p.w[1]);
    await p.sync();
    await p.chain.execute(p.treasury, p.ref, p.w[0]); // really paid 1000000
    const tampered: ExpenseRec = { ...p.exp(), amountUnits: "1000001" }; // but the books say 1000001
    const r = await syncProposal({ reader: p.chain, store: p.store }, { treasury: p.treasury, expense: tampered, proposal: p.ref, declared: TEAM });
    expect(r.paid).toMatchObject({ paid: false });
    expect((r.paid as { reason: string }).reason).toMatch(/amount/);
    expect(p.store.status.get(EXP)).toBe("aprobado");
  });

  it("a payment to a different recipient or with a different receipt memo is not accepted either", async () => {
    for (const change of [{ payoutAddress: "SomebodyElse01" }, { receiptSha256: "c".repeat(64) }] as const) {
      const p = await proposed();
      await p.chain.approve(p.treasury, p.ref, p.w[0]);
      await p.chain.approve(p.treasury, p.ref, p.w[1]);
      await p.sync();
      await p.chain.execute(p.treasury, p.ref, p.w[0]);
      const r = await syncProposal({ reader: p.chain, store: p.store }, { treasury: p.treasury, expense: { ...p.exp(), ...change }, proposal: p.ref, declared: TEAM });
      expect(r.paid).toMatchObject({ paid: false });
      expect(p.store.status.get(EXP)).toBe("aprobado");
    }
  });

  it("the browser cannot make a request 'pagado': a signature it sends is verified, and a wrong one is refused", async () => {
    const p = await proposed();
    await p.chain.approve(p.treasury, p.ref, p.w[0]);
    await p.chain.approve(p.treasury, p.ref, p.w[1]);
    await p.sync();
    // Before the proposal is executed on the chain, no signature can pay it.
    const early = await p.sync("some-signature");
    expect(early).toMatchObject({ expense: "aprobado", chain: "aprobada" });
    expect(p.store.paidSignatures.size).toBe(0);
    await p.chain.execute(p.treasury, p.ref, p.w[0]);
    const direct = await verifyAndMarkPaid({ reader: p.chain, store: p.store }, { treasury: p.treasury, expense: p.exp(), proposal: p.ref, state: await p.chain.getProposalState(p.treasury, p.ref), signature: "made-up-signature" });
    expect(direct).toMatchObject({ paid: false });
    expect(p.store.status.get(EXP)).toBe("aprobado");
  });

  it("a request that is not approved cannot be marked paid even with a real executed payment", async () => {
    const p = await proposed(); // still 'propuesto'
    await p.chain.approve(p.treasury, p.ref, p.w[0]);
    await p.chain.approve(p.treasury, p.ref, p.w[1]);
    const { signature } = await p.chain.execute(p.treasury, p.ref, p.w[0]);
    const state = await p.chain.getProposalState(p.treasury, p.ref);
    expect(await code(verifyAndMarkPaid({ reader: p.chain, store: p.store }, { treasury: p.treasury, expense: p.exp("propuesto"), proposal: p.ref, state, signature }))).toBe("bad_state");
    expect(p.store.status.get(EXP)).toBe("propuesto");
  });

  it("a read error from the chain never marks anything paid", async () => {
    const p = await proposed();
    await p.chain.approve(p.treasury, p.ref, p.w[0]);
    await p.chain.approve(p.treasury, p.ref, p.w[1]);
    await p.sync();
    await p.chain.execute(p.treasury, p.ref, p.w[0]);
    const broken = Object.create(p.chain) as ChainReader;
    broken.verifyPayment = async () => { throw new Error("rpc down"); };
    const r = await syncProposal({ reader: broken, store: p.store }, { treasury: p.treasury, expense: p.exp(), proposal: p.ref, declared: TEAM });
    expect(r.paid).toMatchObject({ paid: false });
    expect(p.store.status.get(EXP)).toBe("aprobado");
  });
});

describe("a real payment cannot be reused to pay a different, still unpaid request", () => {
  it("another executed payment with the SAME recipient, amount and memo does not mark this request as paid", async () => {
    const s = await setup();
    // Request 1 is really paid on the chain.
    const ref1 = await s.chain.createPaymentProposal(s.treasury, s.want, s.w[0]);
    await s.chain.approve(s.treasury, ref1, s.w[0]);
    await s.chain.approve(s.treasury, ref1, s.w[1]);
    const { signature: paidSig } = await s.chain.execute(s.treasury, ref1, s.w[0]);
    // Request 2 has the very same recipient, amount and receipt, its proposal is approved but NOT executed.
    const ref2 = await s.chain.createPaymentProposal(s.treasury, s.want, s.w[0]);
    await s.chain.approve(s.treasury, ref2, s.w[0]);
    await s.chain.approve(s.treasury, ref2, s.w[1]);
    const state2 = await s.chain.getProposalState(s.treasury, ref2);
    expect(state2.status).toBe("aprobada");
    const exp2: ExpenseRec = { ...s.expense, id: "exp-2", status: "aprobado" };
    s.store.seed("exp-2", "aprobado");
    // The signature really is a valid payment of those exact terms...
    expect((await s.chain.verifyPayment(s.treasury, s.want, paidSig)).ok).toBe(true);
    // ...but it is not the execution of request 2's proposal, so request 2 must stay unpaid.
    const v = await verifyAndMarkPaid({ reader: s.chain, store: s.store }, { treasury: s.treasury, expense: exp2, proposal: ref2, state: state2, signature: paidSig });
    expect(v).toMatchObject({ paid: false });
    expect(s.store.status.get("exp-2")).toBe("aprobado");
    // Even if request 2's proposal is executed, only ITS OWN execution signature counts.
    const { signature: sig2 } = await s.chain.execute(s.treasury, ref2, s.w[0]);
    const state2b = await s.chain.getProposalState(s.treasury, ref2);
    expect(await verifyAndMarkPaid({ reader: s.chain, store: s.store }, { treasury: s.treasury, expense: exp2, proposal: ref2, state: state2b, signature: paidSig })).toMatchObject({ paid: false, reason: expect.stringMatching(/not the one that executed/) });
    expect(await verifyAndMarkPaid({ reader: s.chain, store: s.store }, { treasury: s.treasury, expense: exp2, proposal: ref2, state: state2b, signature: sig2 })).toMatchObject({ paid: true });
  });
});

describe("a signature of another treasury's payment is never accepted", () => {
  it("verifyPayment of the adapter refuses it, so the request stays approved", async () => {
    const a = await setup();
    const b = await setup();
    const refA = await a.chain.createPaymentProposal(a.treasury, a.want, a.w[0]);
    await a.chain.approve(a.treasury, refA, a.w[0]);
    await a.chain.approve(a.treasury, refA, a.w[1]);
    const { signature } = await a.chain.execute(a.treasury, refA, a.w[0]);
    const foreign = await a.chain.verifyPayment(b.treasury as TreasuryRef, b.want, signature);
    expect(foreign.ok).toBe(false);
  });
});

describe("no payment without the declared team: an organization that declares 2 of 3 but is not there yet", () => {
  async function lone(members = 1, threshold = 1) {
    const chain = new FakeOnchainAdapter();
    const w = [new FakeWallet("Admin0Wallet1"), new FakeWallet("Admin1Wallet1"), new FakeWallet("Admin2Wallet1")];
    const t = await chain.createTreasury({ members: w.slice(0, members).map((x) => x.address), threshold, asset }, w[0]);
    chain.deposit(t, "5000000");
    const expense: ExpenseRec = { id: EXP, fundId: FUND, status: "solicitado", amountUnits: "1000000", payoutAddress: RECIPIENT, receiptSha256: HASH };
    const ledger: Ledger = { incomes: [{ fundId: FUND, amountUnits: "3000000" }], expenses: [{ fundId: FUND, status: "solicitado", amountUnits: "1000000" }], reserveUnits: "0" };
    const store = new MemoryProposalStore();
    store.seed(EXP, "solicitado");
    return { chain, w, t, expense, ledger, store };
  }

  it("a lone creator at threshold 1 cannot get a proposal prepared or registered", async () => {
    const s = await lone();
    expect(await code(prepareProposal(s.chain, { treasury: s.t, expense: s.expense, ledger: s.ledger, hasProposal: false, declared: TEAM }))).toBe("team_incomplete");
    // even if the admin creates the proposal straight on the chain, the app refuses to record it
    const ref = await s.chain.createPaymentProposal(s.t, { to: RECIPIENT, amountUnits: "1000000", memo: HASH }, s.w[0]);
    expect(await code(registerProposal({ reader: s.chain, store: s.store }, { treasury: s.t, expense: s.expense, ledger: s.ledger, hasProposal: false, declared: TEAM, chainRef: ref.chainRef, createdBy: "m" }))).toBe("team_incomplete");
    expect(s.store.status.get(EXP)).toBe("solicitado");
  });

  it("2 members at threshold 1, and 3 members at threshold 1, are still not ready", async () => {
    for (const members of [2, 3]) {
      const s = await lone(members, 1);
      const err = await prepareProposal(s.chain, { treasury: s.t, expense: s.expense, ledger: s.ledger, hasProposal: false, declared: TEAM }).catch((e) => e as ProposalError);
      expect(err).toBeInstanceOf(ProposalError);
      expect((err as ProposalError).code).toBe("team_incomplete");
    }
  });

  it("with 3 members and threshold 2 the same request is prepared", async () => {
    const s = await lone(3, 2);
    expect(await code(prepareProposal(s.chain, { treasury: s.t, expense: s.expense, ledger: s.ledger, hasProposal: false, declared: TEAM }))).toBe("ok");
  });

  it("fails closed when the chain cannot be read", async () => {
    const s = await lone(3, 2);
    const broken = { ...s.chain, getTreasuryConfig: async () => { throw new Error("rpc down"); }, getTreasuryBalance: (t: TreasuryRef) => s.chain.getTreasuryBalance(t) } as unknown as ChainReader;
    expect(await code(prepareProposal(broken, { treasury: s.t, expense: s.expense, ledger: s.ledger, hasProposal: false, declared: TEAM }))).toBe("chain_unavailable");
  });

  it("a proposal approved and executed by ONE vote on a threshold-1 account is never 'aprobado' nor 'pagado' in the app", async () => {
    const s = await lone(2, 1);
    const ref = await s.chain.createPaymentProposal(s.t, { to: RECIPIENT, amountUnits: "1000000", memo: HASH }, s.w[0]);
    s.store.seed(EXP, "propuesto");
    await s.chain.approve(s.t, ref, s.w[0]);
    const sync = (status: ExpenseStatus, clientSignature?: string) => syncProposal({ reader: s.chain, store: s.store }, { treasury: s.t, expense: { ...s.expense, status }, proposal: ref, declared: TEAM, clientSignature });
    // the chain says "approved" (1 vote is enough there), the organization says it needs 2
    expect(await sync("propuesto")).toMatchObject({ expense: "propuesto", chain: "aprobada", held: "team_incomplete" });
    const { signature } = await s.chain.execute(s.t, ref, s.w[0]);
    expect(await sync("propuesto", signature)).toMatchObject({ expense: "propuesto", chain: "ejecutada", held: "team_incomplete" });
    expect(s.store.status.get(EXP)).toBe("propuesto");
    expect(s.store.paidSignatures.size).toBe(0);
  });

  it("with the declared team, one approval is not enough and two are", async () => {
    const s = await lone(3, 2);
    const ref = await s.chain.createPaymentProposal(s.t, { to: RECIPIENT, amountUnits: "1000000", memo: HASH }, s.w[0]);
    s.store.seed(EXP, "propuesto");
    const sync = () => syncProposal({ reader: s.chain, store: s.store }, { treasury: s.t, expense: { ...s.expense, status: s.store.status.get(EXP)! }, proposal: ref, declared: TEAM });
    await s.chain.approve(s.t, ref, s.w[0]);
    expect((await sync()).expense).toBe("propuesto");
    await s.chain.approve(s.t, ref, s.w[1]);
    expect(await sync()).toMatchObject({ expense: "aprobado" });
  });

  it("even with enough votes, an unready chain (read at sync time) or an unreadable one holds the request", async () => {
    const s = await lone(3, 2);
    const ref = await s.chain.createPaymentProposal(s.t, { to: RECIPIENT, amountUnits: "1000000", memo: HASH }, s.w[0]);
    s.store.seed(EXP, "propuesto");
    await s.chain.approve(s.t, ref, s.w[0]);
    await s.chain.approve(s.t, ref, s.w[1]);
    const run = (reader: ChainReader) => syncProposal({ reader, store: s.store }, { treasury: s.t, expense: { ...s.expense, status: "propuesto" }, proposal: ref, declared: TEAM });
    const weak = { ...s.chain, getProposalState: (t: TreasuryRef, p: ProposalRef) => s.chain.getProposalState(t, p), getTreasuryConfig: async () => ({ members: ["a", "b", "c"], threshold: 1, treasuryAddress: "v" }) } as unknown as ChainReader;
    expect(await run(weak)).toMatchObject({ expense: "propuesto", held: "team_incomplete" });
    const blind = { ...s.chain, getProposalState: (t: TreasuryRef, p: ProposalRef) => s.chain.getProposalState(t, p), getTreasuryConfig: async () => { throw new Error("down"); } } as unknown as ChainReader;
    expect(await run(blind)).toMatchObject({ expense: "propuesto", held: "team_incomplete" });
    expect(await run(s.chain)).toMatchObject({ expense: "aprobado" });
  });
});
