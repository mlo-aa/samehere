import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
import type { SupabaseClient } from "@supabase/supabase-js";
import { loadMetrics, V2_RELEASE } from "./metricsData";
import { metricsCsv } from "./metricsCsv";

const NOW = new Date("2026-12-09T12:00:00Z");
const H = (n: number) => String(n).padStart(64, "0");
const asset = { code: "USDC", id: "USDC-G", decimals: 7 };
const org = (id: string, name: string, created: string, extra: Record<string, unknown> = {}) => ({ id, name, chain: "stellar", treasury_address: `C${id}`, multisig_ref: `C${id}`, threshold: 2, asset, created_at: created, is_test: false, ...extra });

function fakeDb(tables: Record<string, Record<string, unknown>[]>, opts: { noIsTest?: boolean; users?: { id: string; created_at: string; last_sign_in_at: string | null }[] } = {}) {
  return {
    from: (t: string) => ({
      select: (cols: string) => {
        const err = opts.noIsTest && t === "organizations" && cols.includes("is_test");
        const rows = (tables[t] ?? []).map((r) => (opts.noIsTest ? Object.fromEntries(Object.entries(r).filter(([k]) => k !== "is_test")) : r));
        const q = { order: () => q, range: (a: number, b: number) => Promise.resolve(err ? { data: null, error: { message: "column is_test does not exist" } } : { data: rows.slice(a, b + 1), error: null }) };
        return q;
      },
    }),
    auth: { admin: { listUsers: async () => ({ data: { users: opts.users ?? [] }, error: null }) } },
  } as unknown as SupabaseClient;
}

const tables = () => ({
  organizations: [org("a", "Orbit", "2026-12-08T00:00:00Z"), org("b", "Old crew", "2026-11-01T00:00:00Z"), org("t", "QA sandbox", "2026-12-08T00:00:00Z", { is_test: true }), { ...org("s", "Solana one", "2026-11-01T00:00:00Z"), chain: "solana" }],
  members: [
    { id: "m1", org_id: "a", user_id: "u1", role: "admin", wallet_verified_at: "2026-12-08" }, { id: "m2", org_id: "a", user_id: "u2", role: "solicitante", wallet_verified_at: null },
    { id: "m3", org_id: "b", user_id: "u3", role: "lector", wallet_verified_at: null }, { id: "m4", org_id: "t", user_id: "u4", role: "admin", wallet_verified_at: "2026-12-08" },
  ],
  expenses: [{ id: "e1", org_id: "a", amount_units: "30000000", status: "pagado" }, { id: "e2", org_id: "a", amount_units: "5000000", status: "propuesto" }, { id: "e3", org_id: "t", amount_units: "99000000", status: "pagado" }],
  proposals: [
    { id: "p1", expense_id: "e1", execute_signature: H(1), verified_at: "2026-12-08T10:00:00Z", created_at: "2026-12-08T09:00:00Z" },
    { id: "p2", expense_id: "e2", execute_signature: null, verified_at: null, created_at: "2026-12-08T09:00:00Z" },
    { id: "p3", expense_id: "e3", execute_signature: H(3), verified_at: "2026-12-08T10:00:00Z", created_at: "2026-12-08T09:00:00Z" },
  ],
  incomes: [{ id: "i1", org_id: "a", chain_signature: H(2), amount_units: "100000000", block_time: "2026-12-07T10:00:00Z", detected_at: "2026-12-07T10:05:00Z" }, { id: "i2", org_id: "b", chain_signature: H(4), amount_units: "10000000", block_time: "2026-11-02T10:00:00Z", detected_at: "2026-11-02T10:05:00Z" }],
  events: [{ id: 1, org_id: "a", type: "admin.activated", payload: { method: "team-rotation" }, created_at: "2026-12-08T11:00:00Z" }, { id: 2, org_id: "a", type: "admin.activated", payload: { method: "invite" }, created_at: "2026-12-08T11:00:00Z" }, { id: 3, org_id: "a", type: "fund.created", payload: {}, created_at: "2026-12-08T12:00:00Z" }],
  user_wallets: [{ user_id: "u1", created_at: "2026-12-08T00:00:00Z" }, { user_id: "u4", created_at: "2026-12-08T00:00:00Z" }],
});
const users = [
  { id: "u1", created_at: "2026-12-01T00:00:00Z", last_sign_in_at: "2026-12-08T00:00:00Z" }, { id: "u2", created_at: "2026-12-02T00:00:00Z", last_sign_in_at: "2026-11-20T00:00:00Z" },
  { id: "u3", created_at: "2026-10-01T00:00:00Z", last_sign_in_at: null }, { id: "u4", created_at: "2026-12-03T00:00:00Z", last_sign_in_at: "2026-12-08T00:00:00Z" }, { id: "u5", created_at: "2026-12-04T00:00:00Z", last_sign_in_at: "2026-12-04T00:00:00Z" },
];
const inspect = async (_rpc: string, addr: string) => (addr === "Ca" ? { wasmHash: "v2hash", version: 2 } : addr === "Cb" ? { wasmHash: "oldhash", version: 1 } : { wasmHash: null, version: null });
const run = (range: "7d" | "30d" | "all", tests: boolean, extra = {}) => loadMetrics(range, tests, { db: fakeDb(tables(), { users, ...extra }), now: NOW, rpcUrl: "x", v2Hash: "v2hash", inspect });

describe("loadMetrics", () => {
  it("counts only Stellar organizations and leaves test ones out by default", async () => {
    const m = await run("all", false);
    expect(m.people.orgs).toBe(2);
    expect(m.contracts.total).toBe(2);
    expect(m.contracts.items.map((c) => c.name)).toEqual(["Orbit", "Old crew"]);
    expect(m.people.perOrg.map((o) => o.org)).toEqual(["Orbit", "Old crew"]);
  });
  it("includes tests when asked, and never deletes them from the data", async () => {
    const m = await run("all", true);
    expect(m.people.orgs).toBe(3);
    expect(m.contracts.items.find((c) => c.name === "QA sandbox")?.isTest).toBe(true);
    expect(m.tx.payments).toBe(2);
  });
  it("detects v2 / v1 on the chain and falls back to the date when the chain cannot be read", async () => {
    const m = await run("all", true);
    const by = (n: string) => m.contracts.items.find((c) => c.name === n)!;
    expect(by("Orbit")).toMatchObject({ version: "v2", method: "wasm hash", wasmHash: "v2hash" });
    expect(by("Old crew")).toMatchObject({ version: "v1", method: "version()" });
    expect(by("QA sandbox")).toMatchObject({ version: Date.parse("2026-12-08") < Date.parse(V2_RELEASE) ? "v1" : "v2", method: "date (estimated)" });
    expect(m.contracts.estimated).toBe(1);
  });
  it("counts payments, deposits, rotations, approvals and volume in the range", async () => {
    const m = await run("7d", false);
    expect(m.tx).toMatchObject({ payments: 1, deposits: 1, rotations: 1, approvalsMin: 2 });
    expect(m.volume).toEqual({ paidUnits: "30000000", depositedUnits: "100000000", totalUnits: "130000000" });
    const pay = m.tx.items.find((i) => i.kind === "payment")!;
    expect(pay.url).toBe(`https://stellar.expert/explorer/testnet/tx/${H(1)}`);
    expect(m.tx.items.find((i) => i.kind === "rotation")!.url).toContain("/contract/Ca");
    const all = await run("all", false);
    expect(all.tx.deposits).toBe(2); // the November deposit is outside 7 days
    expect(m.tx.deposits).toBe(1);
  });
  it("a payment that is not 'pagado' or has no transaction never counts", async () => {
    const m = await run("all", false);
    expect(m.tx.items.filter((i) => i.kind === "payment")).toHaveLength(1);
  });
  it("counts people; a user whose only organizations are tests drops out unless tests are included", async () => {
    const a = await run("all", false);
    expect(a.people.users).toBe(4); // u4 only belongs to the test org
    expect(a.people.wallets).toBe(1);
    expect(a.people.admins).toBe(1);
    const b = await run("all", true);
    expect(b.people.users).toBe(5);
    expect(b.people.wallets).toBe(2);
    expect(b.people.admins).toBe(2);
  });
  it("active users and growth", async () => {
    const m = await run("all", false);
    expect(m.activity).toMatchObject({ active7: 2, active30: 3, activeOrgs: 1 });
    expect(m.growth.users.at(-1)?.total).toBe(4);
    expect(m.growth.orgs.at(-1)?.total).toBe(2);
  });
  it("reads without is_test when migration 0016 is not applied, and says so", async () => {
    const m = await run("all", false, { noIsTest: true });
    expect(m.testFlagAvailable).toBe(false);
    expect(m.people.orgs).toBe(3); // nothing can be excluded yet
  });
  it("the CSV carries the same figures", async () => {
    const csv = metricsCsv(await run("7d", false));
    expect(csv.split("\r\n")[0]).toBe("section,name,value,date,organization,amount_usdc,tx_hash,explorer_url");
    expect(csv).toContain("summary,payments_executed,1");
    expect(csv).toContain("summary,volume_total,13");
    expect(csv).toContain(`transaction,payment,,2026-12-08T10:00:00Z,Orbit,3,${H(1)},https://stellar.expert/explorer/testnet/tx/${H(1)}`);
  });
});
