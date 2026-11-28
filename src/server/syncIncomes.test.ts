import { describe, expect, it } from "vitest";
import type { ChainReader } from "@/chain/port";
import { FakeOnchainAdapter } from "@/chain/testing/fakeOnchain";
import { FakeWallet } from "@/chain/testing/common";
import { fundBudget, type IncomeRow } from "@/domain/liquidity";
import { SingleFlight } from "./singleFlight";
import { MemoryIncomeStore, SyncTooLargeError, supabaseIncomeStore, syncIncomes, type IncomesTable } from "./syncIncomes";

const asset = { code: "USDC", id: "FakeMint1111", decimals: 6 };
const ORG = "org-1";
async function setup() {
  const chain = new FakeOnchainAdapter();
  const w = [new FakeWallet("Member0Addr1"), new FakeWallet("Member1Addr1")];
  const t = await chain.createTreasury({ members: w.map((x) => x.address), threshold: 2, asset }, w[0]);
  const store = new MemoryIncomeStore();
  const sync = (opts?: { pageSize?: number; maxPages?: number }, reader: ChainReader = chain) => syncIncomes(reader, store, { id: ORG, treasury: t }, opts);
  return { chain, t, store, sync };
}

describe("syncIncomes", () => {
  it("a deposit to the vault becomes an unassigned income with its amount and sender", async () => {
    const { chain, t, store, sync } = await setup();
    const d = chain.deposit(t, "3000000000", "SponsorWallet001");
    const r = await sync();
    expect(r).toMatchObject({ fetched: 1, inserted: 1 });
    expect(store.all(ORG)).toMatchObject([{ chainSignature: d.signature, amountUnits: "3000000000", fromAddress: "SponsorWallet001" }]);
  });

  it("syncing twice does not duplicate", async () => {
    const { chain, t, store, sync } = await setup();
    chain.deposit(t, "1000000");
    chain.deposit(t, "2000000");
    expect((await sync()).inserted).toBe(2);
    expect(await sync()).toMatchObject({ fetched: 0, inserted: 0 });
    expect(store.all(ORG)).toHaveLength(2);
  });

  it("syncing again after a new deposit adds only the new one", async () => {
    const { chain, t, store, sync } = await setup();
    chain.deposit(t, "1000000");
    await sync();
    const d2 = chain.deposit(t, "2500000");
    const r = await sync();
    expect(r).toMatchObject({ fetched: 1, inserted: 1 });
    expect(store.all(ORG).map((x) => x.chainSignature)).toContain(d2.signature);
    expect(store.all(ORG)).toHaveLength(2);
  });

  it("concurrent syncs (two tabs, the button and the timer) cannot duplicate either", async () => {
    const { chain, t, store, sync } = await setup();
    for (let i = 0; i < 4; i++) chain.deposit(t, String(1000000 + i));
    await Promise.all([sync(), sync(), sync()]);
    expect(store.all(ORG)).toHaveLength(4);
  });

  it("reads a long backlog in pages and finds everything", async () => {
    const { chain, t, store, sync } = await setup();
    for (let i = 1; i <= 7; i++) chain.deposit(t, String(i * 1000000));
    const r = await sync({ pageSize: 3 });
    expect(r).toMatchObject({ fetched: 7, inserted: 7, pages: 3 });
    expect(store.all(ORG).map((x) => x.amountUnits).sort()).toEqual(["1000000", "2000000", "3000000", "4000000", "5000000", "6000000", "7000000"]);
  });

  it("a backlog larger than the page cap fails and stores NOTHING: it never keeps only the newest part", async () => {
    const { chain, t, store, sync } = await setup();
    for (let i = 1; i <= 7; i++) chain.deposit(t, String(i * 1000000));
    await expect(sync({ pageSize: 2, maxPages: 2 })).rejects.toBeInstanceOf(SyncTooLargeError);
    expect(store.all(ORG)).toHaveLength(0);
    // With a bigger cap the same treasury syncs completely, so no income was lost in between.
    expect((await sync({ pageSize: 2, maxPages: 10 })).inserted).toBe(7);
  });

  it("a sync of exactly the cap works", async () => {
    const { chain, t, sync } = await setup();
    for (let i = 1; i <= 4; i++) chain.deposit(t, String(i));
    expect((await sync({ pageSize: 2, maxPages: 3 })).inserted).toBe(4);
  });

  it("an empty treasury syncs to nothing", async () => {
    const { sync } = await setup();
    expect(await sync()).toEqual({ fetched: 0, inserted: 0, pages: 1 });
  });

  it("two organizations keep separate incomes even with the same chain signature", async () => {
    const store = new MemoryIncomeStore();
    const row = { chainSignature: "same", amountUnits: "1", fromAddress: null, blockTime: null };
    expect(await store.insertNew("a", [row])).toBe(1);
    expect(await store.insertNew("b", [row])).toBe(1);
    expect(await store.insertNew("a", [row])).toBe(0);
  });

  it("does not swallow chain errors: a failing read fails the sync and stores nothing", async () => {
    const { store, t } = await setup();
    const broken = { listIncomingTransfers: async () => { throw new Error("rpc down"); } } as unknown as ChainReader;
    await expect(syncIncomes(broken, store, { id: ORG, treasury: t })).rejects.toThrow("rpc down");
    expect(store.all(ORG)).toHaveLength(0);
  });

  it("ignores zero or negative amounts instead of storing them", async () => {
    const { store, t } = await setup();
    const odd = { listIncomingTransfers: async () => [{ signature: "z", amountUnits: "0", fromAddress: null, blockTime: null }, { signature: "ok", amountUnits: "5", fromAddress: null, blockTime: 1700000000 }] } as unknown as ChainReader;
    expect((await syncIncomes(odd, store, { id: ORG, treasury: t })).inserted).toBe(1);
    expect(store.all(ORG)[0].blockTime?.toISOString()).toBe("2023-11-14T22:13:20.000Z");
  });
});

describe("assigned incomes add to the fund budget", () => {
  it("only incomes assigned to a fund count, and sums are exact in BigInt", async () => {
    const { chain, t, store, sync } = await setup();
    chain.deposit(t, "3000000000", "Acme Sponsor");
    chain.deposit(t, "999");
    await sync();
    const [big, small] = store.all(ORG).sort((a, b) => b.amountUnits.length - a.amountUnits.length);
    const FUND = "fund-community-event";
    const incomes = (assigned: Record<string, string | null>): IncomeRow[] =>
      store.all(ORG).map((i) => ({ fundId: assigned[i.chainSignature] ?? null, amountUnits: i.amountUnits }));
    expect(fundBudget(incomes({}), FUND)).toBe(0n); // everything unassigned
    expect(fundBudget(incomes({ [big.chainSignature]: FUND }), FUND)).toBe(3000000000n);
    expect(fundBudget(incomes({ [big.chainSignature]: FUND, [small.chainSignature]: FUND }), FUND)).toBe(3000000999n);
    await sync(); // syncing again never undoes or double counts an assignment
    expect(store.all(ORG)).toHaveLength(2);
  });
});

describe("supabaseIncomeStore", () => {
  it("asks for ON CONFLICT DO NOTHING on (org_id, chain_signature) and reports only real inserts", async () => {
    const calls: { rows?: Record<string, unknown>[]; opts?: unknown; order?: unknown }[] = [];
    const db = {
      from: () => ({
        select: () => ({ eq: () => ({ order: (_c: string, o: unknown) => { calls.push({ order: o }); return { limit: async () => ({ data: [{ chain_signature: "SIGNEW" }], error: null }) }; } }) }),
        upsert: (rows: Record<string, unknown>[], opts: unknown) => { calls.push({ rows, opts }); return { select: async () => ({ data: [{ id: 1 }], error: null }) }; },
      }),
    } as unknown as IncomesTable;
    const store = supabaseIncomeStore(db);
    expect(await store.latestSignature("org")).toBe("SIGNEW");
    expect(calls[0].order).toEqual({ ascending: false, nullsFirst: false });
    const n = await store.insertNew("org", [{ chainSignature: "s1", amountUnits: "5", fromAddress: "x", blockTime: new Date("2026-01-01T00:00:00Z") }, { chainSignature: "s2", amountUnits: "6", fromAddress: null, blockTime: null }]);
    expect(n).toBe(1); // the DB ignored the duplicate
    expect(calls[1].opts).toEqual({ onConflict: "org_id,chain_signature", ignoreDuplicates: true });
    expect(calls[1].rows).toEqual([
      { org_id: "org", chain_signature: "s1", amount_units: "5", from_address: "x", block_time: "2026-01-01T00:00:00.000Z" },
      { org_id: "org", chain_signature: "s2", amount_units: "6", from_address: null, block_time: null },
    ]);
  });
  it("turns database errors into exceptions", async () => {
    const db = { from: () => ({ upsert: () => ({ select: async () => ({ data: null, error: { message: "nope" } }) }) }) } as unknown as IncomesTable;
    await expect(supabaseIncomeStore(db).insertNew("o", [{ chainSignature: "s", amountUnits: "1", fromAddress: null, blockTime: null }])).rejects.toThrow("nope");
  });
});

describe("SingleFlight", () => {
  it("shares one in-flight run and reuses a fresh result", async () => {
    let t = 0, runs = 0;
    const sf = new SingleFlight<number>(5000, () => t);
    const job = async () => { runs++; await new Promise((r) => setTimeout(r, 5)); return runs; };
    const [a, b, c] = await Promise.all([sf.run("k", job), sf.run("k", job), sf.run("k", job)]);
    expect(runs).toBe(1);
    expect([a.value, b.value, c.value]).toEqual([1, 1, 1]);
    t = 4000;
    expect((await sf.run("k", job)).cached).toBe(true);
    expect(runs).toBe(1);
    t = 6000;
    expect((await sf.run("k", job)).cached).toBe(false);
    expect(runs).toBe(2);
    expect((await sf.run("k", job, { force: true })).cached).toBe(false);
    expect(runs).toBe(3);
  });
  it("keys are independent and a failure is not cached", async () => {
    const sf = new SingleFlight<number>(5000);
    await expect(sf.run("a", async () => { throw new Error("x"); })).rejects.toThrow("x");
    expect((await sf.run("a", async () => 7)).value).toBe(7);
    expect((await sf.run("b", async () => 8)).value).toBe(8);
  });
});
