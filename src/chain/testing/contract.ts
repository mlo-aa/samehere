// One contract suite for every chain adapter. If a test here only makes sense for one model
// (on-chain approvals vs off-chain signatures), the interface is wrong and must be fixed.
import { describe, expect, it, afterAll, afterEach } from "vitest";
import type { AssetRef, ChainReader, ChainSigner, TreasuryRef, WalletPort, Units } from "../port";

export interface ContractHarness {
  reader: ChainReader;
  signer: ChainSigner;
  asset: AssetRef;
  /** A wallet that can sign and pay its own fees. */
  newWallet(): Promise<WalletPort>;
  /** A valid recipient address. */
  newAddress(): Promise<string>;
  /** Money arriving at the treasury from outside the app. */
  deposit(t: TreasuryRef, amountUnits: Units): Promise<{ signature: string }>;
  /** Runs after every test (e.g. give leftover test funds back). */
  afterEach?(): Promise<void>;
  teardown?(): Promise<void>;
}

export interface ContractOptions { timeoutMs?: number }

const HASH_A = "a".repeat(64);
// Vote lists have set semantics: Squads stores them sorted by address, not in vote order.
const sorted = (xs: string[]) => [...xs].sort();
const HASH_B = "b".repeat(64);
const D = { threshold: 2, members: 3 }; // the declared team in the team-building tests

export function runChainContract(label: string, makeHarness: () => Promise<ContractHarness> | ContractHarness, opts: ContractOptions = {}) {
  const T = opts.timeoutMs ?? 5_000;
  let hp: Promise<ContractHarness> | undefined;
  const harness = () => (hp ??= Promise.resolve(makeHarness()));

  afterEach(async () => { if (hp) await (await hp).afterEach?.(); }, Math.max(T, 60_000));
  afterAll(async () => { await (await harness()).teardown?.(); }, Math.max(T * 10, 60_000));

  async function setup(fund: Units | null = "5000000", n = 3, threshold = 2) {
    const h = await harness();
    const wallets: WalletPort[] = [];
    for (let i = 0; i < n; i++) wallets.push(await h.newWallet());
    const t = await h.signer.createTreasury({ members: wallets.map((w) => w.address), threshold, asset: h.asset }, wallets[0]);
    if (fund) await h.deposit(t, fund);
    return { h, t, wallets, [Symbol.iterator]: undefined };
  }
  async function propose(amount: Units, memo?: string, fund: Units | null = "5000000") {
    const s = await setup(fund);
    const to = await s.h.newAddress();
    const p = await s.h.signer.createPaymentProposal(s.t, { to, amountUnits: amount, memo }, s.wallets[0]);
    return { ...s, to, p };
  }

  describe(`chain contract: ${label}`, () => {
    describe("treasury", () => {
      it("creates a treasury that reflects its inputs", async () => {
        const { h, t, wallets } = await setup(null);
        expect(t.chain).toBe(h.reader.chain);
        expect(t.chain).toBe(h.signer.chain);
        expect(t.members).toEqual(wallets.map((w) => w.address));
        expect(t.threshold).toBe(2);
        expect(t.asset).toEqual(h.asset);
        expect(h.reader.validateAddress(t.multisigRef)).toBe(true);
        expect(h.reader.validateAddress(t.treasuryAddress)).toBe(true);
        expect(await h.reader.getTreasuryBalance(t)).toBe("0");
      }, T);

      it("reads membership, threshold and deposit address back from the chain", async () => {
        const { h, t, wallets } = await setup(null);
        const cfg = await h.reader.getTreasuryConfig(t.multisigRef);
        expect(sorted(cfg.members)).toEqual(sorted(wallets.map((w) => w.address)));
        expect(cfg.threshold).toBe(2);
        expect(cfg.treasuryAddress).toBe(t.treasuryAddress);
        await expect(h.reader.getTreasuryConfig(await h.newAddress())).rejects.toThrow();
      }, T * 2);

      it("rejects invalid treasury inputs", async () => {
        const h = await harness();
        const w = [await h.newWallet(), await h.newWallet(), await h.newWallet()];
        const members = w.map((x) => x.address);
        const make = (m: string[], threshold: number) => h.signer.createTreasury({ members: m, threshold, asset: h.asset }, w[0]);
        await expect(make(members, 0)).rejects.toThrow();
        await expect(make(members, 4)).rejects.toThrow();
        await expect(make([], 1)).rejects.toThrow();
        await expect(make([members[0], members[0]], 1)).rejects.toThrow();
        await expect(make([members[0], "not an address!"], 1)).rejects.toThrow();
      }, T);

      it("starts with one member and grows to 3 members at threshold 2, read back from the chain", async () => {
        const h = await harness();
        const [a, b, c] = [await h.newWallet(), await h.newWallet(), await h.newWallet()];
        const t = await h.signer.createTreasury({ members: [a.address], threshold: 1, asset: h.asset }, a);
        expect((await h.reader.getTreasuryConfig(t.multisigRef))).toMatchObject({ members: [a.address], threshold: 1 });
        // 2nd member: the threshold stays 1 (the team is not complete yet)
        const r2 = await h.signer.addMember(t, { member: b.address, declared: D }, a);
        expect(r2.threshold).toBe(1);
        expect(sorted(r2.members)).toEqual(sorted([a.address, b.address]));
        // 3rd member together with the higher threshold
        const r3 = await h.signer.addMember(t, { member: c.address, newThreshold: 2, declared: D }, b);
        expect(r3.threshold).toBe(2);
        const cfg = await h.reader.getTreasuryConfig(t.multisigRef);
        expect(sorted(cfg.members)).toEqual(sorted([a.address, b.address, c.address]));
        expect(cfg.threshold).toBe(2);
      }, T * 6);

      it("addMember refuses non-members, duplicates, bad thresholds and any change once the threshold is above 1", async () => {
        const h = await harness();
        const [a, b, c, outsider] = [await h.newWallet(), await h.newWallet(), await h.newWallet(), await h.newWallet()];
        const t = await h.signer.createTreasury({ members: [a.address], threshold: 1, asset: h.asset }, a);
        await expect(h.signer.addMember(t, { member: b.address, declared: D }, outsider)).rejects.toThrow();
        await expect(h.signer.addMember(t, { member: a.address, declared: D }, a)).rejects.toThrow();
        await expect(h.signer.addMember(t, { member: b.address, newThreshold: 3, declared: D }, a)).rejects.toThrow();
        await expect(h.signer.addMember(t, { member: "not an address!", declared: D }, a)).rejects.toThrow();
        await h.signer.addMember(t, { member: b.address, newThreshold: 2, declared: D }, a);
        await expect(h.signer.addMember(t, { member: c.address, declared: D }, a)).rejects.toThrow(); // threshold is 2 now
        expect((await h.reader.getTreasuryConfig(t.multisigRef)).members).toHaveLength(2);
      }, T * 6);

      it("a plan prepared for an earlier state cannot fill the last seat at an easy threshold, nor add a fourth member", async () => {
        const h = await harness();
        const [a, b, c, d] = [await h.newWallet(), await h.newWallet(), await h.newWallet(), await h.newWallet()];
        const t = await h.signer.createTreasury({ members: [a.address], threshold: 1, asset: h.asset }, a);
        await h.signer.addMember(t, { member: b.address, declared: D }, a);
        // an old plan (made when the chain had 1 member: "just add the wallet") applied with the chain at 2 members: must fail
        await expect(h.signer.addMember(t, { member: c.address, declared: D }, a)).rejects.toThrow();
        expect((await h.reader.getTreasuryConfig(t.multisigRef)).members).toHaveLength(2);
        await h.signer.addMember(t, { member: c.address, newThreshold: 2, declared: D }, a);
        await expect(h.signer.addMember(t, { member: d.address, declared: D }, a)).rejects.toThrow(); // also: threshold is 2 now
      }, T * 8);

      it("a full team stuck at threshold 1 is fixed by ONE threshold-only change, and nothing else is accepted", async () => {
        const h = await harness();
        const [a, b, c, d] = [await h.newWallet(), await h.newWallet(), await h.newWallet(), await h.newWallet()];
        const t = await h.signer.createTreasury({ members: [a.address, b.address, c.address], threshold: 1, asset: h.asset }, a);
        await expect(h.signer.addMember(t, { member: d.address, declared: D }, a)).rejects.toThrow(); // no free seat
        await expect(h.signer.addMember(t, { newThreshold: 1, declared: D }, a)).rejects.toThrow();   // not the declared threshold
        await expect(h.signer.addMember(t, { declared: D }, a)).rejects.toThrow();                      // changes nothing
        const r = await h.signer.addMember(t, { newThreshold: 2, declared: D }, a);
        expect(r.threshold).toBe(2);
        expect(sorted(r.members)).toEqual(sorted([a.address, b.address, c.address]));
        await expect(h.signer.addMember(t, { newThreshold: 2, declared: D }, a)).rejects.toThrow();    // already fixed (and threshold > 1)
      }, T * 8);

      it("validates addresses and builds explorer links", async () => {
        const h = await harness();
        const a = await h.newAddress();
        expect(h.reader.validateAddress(a)).toBe(true);
        for (const bad of ["", " ", "!!", "x".repeat(200)]) expect(h.reader.validateAddress(bad)).toBe(false);
        expect(h.reader.explorerUrl("tx", "SIG123")).toContain("SIG123");
        expect(h.reader.explorerUrl("address", a)).toContain(a);
      }, T);
    });

    describe("proof of wallet control (message signatures)", () => {
      const msg = new TextEncoder().encode("SameHere wants you to prove you control this wallet. Nonce: abc123");

      it("accepts a signature made by the wallet that owns the address", async () => {
        const h = await harness();
        const w = await h.newWallet();
        expect(await h.reader.verifyMessageSignature(w.address, msg, await w.signMessage(msg))).toBe(true);
      }, T * 2);

      it("rejects a signature of another wallet, even one that is a member of the same treasury", async () => {
        const { h, wallets } = await setup(null);
        const sigByB = await wallets[1].signMessage(msg);
        expect(await h.reader.verifyMessageSignature(wallets[0].address, msg, sigByB)).toBe(false);
        expect(await h.reader.verifyMessageSignature(wallets[1].address, msg, sigByB)).toBe(true);
      }, T * 2);

      it("rejects a signature over a different message and garbage, without throwing", async () => {
        const h = await harness();
        const w = await h.newWallet();
        const sig = await w.signMessage(msg);
        expect(await h.reader.verifyMessageSignature(w.address, new TextEncoder().encode("another message"), sig)).toBe(false);
        for (const bad of [new Uint8Array(), new Uint8Array(64), new Uint8Array(3).fill(7)]) {
          expect(await h.reader.verifyMessageSignature(w.address, msg, bad)).toBe(false);
        }
        expect(await h.reader.verifyMessageSignature("!!not-an-address!!", msg, sig)).toBe(false);
      }, T * 2);
    });

    describe("incoming transfers", () => {
      it("lists deposits newest first and updates the balance", async () => {
        const { h, t } = await setup(null);
        const d1 = await h.deposit(t, "1000000");
        const d2 = await h.deposit(t, "2500000");
        expect(await h.reader.getTreasuryBalance(t)).toBe("3500000");
        const list = await h.reader.listIncomingTransfers(t);
        expect(list.map((x) => x.signature)).toEqual([d2.signature, d1.signature]);
        expect(list.map((x) => x.amountUnits)).toEqual(["2500000", "1000000"]);
      }, T * 2);

      it("supports limit and untilSignature (exclusive)", async () => {
        const { h, t } = await setup(null);
        const d1 = await h.deposit(t, "1000000");
        const d2 = await h.deposit(t, "2000000");
        const d3 = await h.deposit(t, "3000000");
        expect((await h.reader.listIncomingTransfers(t, { limit: 2 })).map((x) => x.signature)).toEqual([d3.signature, d2.signature]);
        expect((await h.reader.listIncomingTransfers(t, { untilSignature: d1.signature })).map((x) => x.signature)).toEqual([d3.signature, d2.signature]);
        expect(await h.reader.listIncomingTransfers(t, { untilSignature: d3.signature })).toEqual([]);
      }, T * 3);

      it("pages backwards with beforeSignature (exclusive) until the history is exhausted", async () => {
        const { h, t } = await setup(null);
        const d1 = await h.deposit(t, "1000000");
        const d2 = await h.deposit(t, "2000000");
        const d3 = await h.deposit(t, "3000000");
        expect((await h.reader.listIncomingTransfers(t, { beforeSignature: d3.signature })).map((x) => x.signature)).toEqual([d2.signature, d1.signature]);
        expect((await h.reader.listIncomingTransfers(t, { beforeSignature: d2.signature, limit: 1 })).map((x) => x.signature)).toEqual([d1.signature]);
        expect(await h.reader.listIncomingTransfers(t, { beforeSignature: d1.signature })).toEqual([]);
        const paged: string[] = [];
        let before: string | undefined;
        for (let i = 0; i < 5; i++) {
          const page = await h.reader.listIncomingTransfers(t, { limit: 1, beforeSignature: before });
          if (!page.length) break;
          paged.push(page[0].signature);
          before = page[0].signature;
        }
        expect(paged).toEqual([d3.signature, d2.signature, d1.signature]);
      }, T * 5);
    });

    describe("proposals and votes", () => {
      it("a new proposal is active with no votes", async () => {
        const { h, t, p } = await propose("1000000");
        const s = await h.reader.getProposalState(t, p);
        expect(s).toMatchObject({ status: "activa", approvals: [], rejections: [], threshold: 2 });
        expect(s.executeSignature).toBeUndefined();
      }, T * 2);

      it("rejects invalid payment requests", async () => {
        const { h, t, wallets } = await setup();
        const to = await h.newAddress();
        for (const amountUnits of ["0", "-1", "1.5", "", "abc"]) {
          await expect(h.signer.createPaymentProposal(t, { to, amountUnits }, wallets[0])).rejects.toThrow();
        }
        await expect(h.signer.createPaymentProposal(t, { to: "!!bad", amountUnits: "1" }, wallets[0])).rejects.toThrow();
      }, T * 2);

      it("shows what a proposal really pays: recipient, amount, asset and memo", async () => {
        const { h, t, to, p } = await propose("1234567", HASH_A);
        expect(await h.reader.getProposalDetails(t, p)).toEqual({ to, amountUnits: "1234567", assetId: h.asset.id, memo: HASH_A });
        const noMemo = await propose("7", undefined);
        const d = await noMemo.h.reader.getProposalDetails(noMemo.t, noMemo.p);
        expect(d).toMatchObject({ to: noMemo.to, amountUnits: "7", assetId: noMemo.h.asset.id });
        expect(d.memo).toBeUndefined();
        await expect(h.reader.getProposalDetails(t, { chainRef: "9999" })).rejects.toThrow();
      }, T * 4);

      it("needs the threshold: 1 approval is not enough, 2 are", async () => {
        const { h, t, wallets, p } = await propose("1000000");
        await h.signer.approve(t, p, wallets[0]);
        let s = await h.reader.getProposalState(t, p);
        expect(s.status).toBe("activa");
        expect(sorted(s.approvals)).toEqual([wallets[0].address]);
        await expect(h.signer.execute(t, p, wallets[0])).rejects.toThrow();
        await h.signer.approve(t, p, wallets[1]);
        s = await h.reader.getProposalState(t, p);
        expect(s.status).toBe("aprobada");
        expect(sorted(s.approvals)).toEqual(sorted([wallets[0].address, wallets[1].address]));
      }, T * 4);

      it("a member cannot repeat the same vote and a non-member cannot vote", async () => {
        // Changing a vote (approve -> reject) is adapter-defined: Squads allows it, the fakes do not. Not asserted here.
        const { h, t, wallets, p } = await propose("1000000");
        await h.signer.approve(t, p, wallets[0]);
        await expect(h.signer.approve(t, p, wallets[0])).rejects.toThrow();
        const outsider = await h.newWallet();
        await expect(h.signer.approve(t, p, outsider)).rejects.toThrow();
        const s = await h.reader.getProposalState(t, p);
        expect(sorted(s.approvals)).toEqual([wallets[0].address]);
        expect(s.rejections).toEqual([]);
      }, T * 4);

      it("rejections that make the threshold unreachable reject the proposal", async () => {
        const { h, t, wallets, p } = await propose("1000000");
        await h.signer.reject(t, p, wallets[0]);
        expect((await h.reader.getProposalState(t, p)).status).toBe("activa");
        await h.signer.reject(t, p, wallets[1]);
        const s = await h.reader.getProposalState(t, p);
        expect(s.status).toBe("rechazada");
        expect(sorted(s.rejections)).toEqual(sorted([wallets[0].address, wallets[1].address]));
        await expect(h.signer.approve(t, p, wallets[2])).rejects.toThrow();
        await expect(h.signer.execute(t, p, wallets[2])).rejects.toThrow();
      }, T * 5);
    });

    describe("execution and verification", () => {
      async function executed(memo?: string) {
        const ctx = await propose("1000000", memo);
        await ctx.h.signer.approve(ctx.t, ctx.p, ctx.wallets[0]);
        await ctx.h.signer.approve(ctx.t, ctx.p, ctx.wallets[1]);
        const { signature } = await ctx.h.signer.execute(ctx.t, ctx.p, ctx.wallets[0]);
        return { ...ctx, signature };
      }

      it("executes once the threshold is met and moves the money", async () => {
        const { h, t, p, signature } = await executed();
        expect(signature).toBeTruthy();
        const s = await h.reader.getProposalState(t, p);
        expect(s.status).toBe("ejecutada");
        expect(s.executeSignature).toBe(signature);
        expect(await h.reader.getTreasuryBalance(t)).toBe("4000000");
      }, T * 8);

      it("cannot execute twice", async () => {
        const { h, t, p, wallets } = await executed();
        await expect(h.signer.execute(t, p, wallets[0])).rejects.toThrow();
        expect(await h.reader.getTreasuryBalance(t)).toBe("4000000");
      }, T * 10);

      it("fails to execute without funds and stays approved", async () => {
        const { h, t, wallets, p } = await propose("9000000", undefined, "1000000");
        await h.signer.approve(t, p, wallets[0]);
        await h.signer.approve(t, p, wallets[1]);
        await expect(h.signer.execute(t, p, wallets[0])).rejects.toThrow();
        expect((await h.reader.getProposalState(t, p)).status).toBe("aprobada");
        expect(await h.reader.getTreasuryBalance(t)).toBe("1000000");
      }, T * 6);

      it("verifyPayment accepts the real payment", async () => {
        const { h, t, to, signature } = await executed(HASH_A);
        const v = await h.reader.verifyPayment(t, { to, amountUnits: "1000000", memo: HASH_A }, signature);
        expect(v).toMatchObject({ ok: true, signature, paidUnits: "1000000", to });
        expect(v.reason).toBeUndefined();
      }, T * 8);

      it("verifyPayment skips the memo check when no memo is requested", async () => {
        const { h, t, to, signature } = await executed(HASH_A);
        expect((await h.reader.verifyPayment(t, { to, amountUnits: "1000000" }, signature)).ok).toBe(true);
      }, T * 8);

      it("verifyPayment returns ok:false with a reason on a memo mismatch", async () => {
        const { h, t, to, signature } = await executed(HASH_A);
        const v = await h.reader.verifyPayment(t, { to, amountUnits: "1000000", memo: HASH_B }, signature);
        expect(v.ok).toBe(false);
        expect(v.reason).toMatch(/memo/i);
      }, T * 8);

      it("verifyPayment rejects a different amount or a different recipient", async () => {
        const { h, t, to, signature } = await executed(HASH_A);
        const amount = await h.reader.verifyPayment(t, { to, amountUnits: "1000001", memo: HASH_A }, signature);
        expect(amount.ok).toBe(false);
        expect(amount.reason).toBeTruthy();
        const other = await h.reader.verifyPayment(t, { to: await h.newAddress(), amountUnits: "1000000", memo: HASH_A }, signature);
        expect(other.ok).toBe(false);
        expect(other.reason).toBeTruthy();
      }, T * 8);

      it("verifyPayment returns ok:false (does not throw) for an unknown signature", async () => {
        const { h, t, to } = await propose("1000000");
        const v = await h.reader.verifyPayment(t, { to, amountUnits: "1000000" }, "does-not-exist-" + "1".repeat(40));
        expect(v.ok).toBe(false);
        expect(v.reason).toBeTruthy();
      }, T * 3);

      it("verifyPayment does not accept a payment of another treasury", async () => {
        const a = await executed();
        const b = await setup();
        const v = await a.h.reader.verifyPayment(b.t, { to: a.to, amountUnits: "1000000" }, a.signature);
        expect(v.ok).toBe(false);
      }, T * 10);
    });
  });
}
