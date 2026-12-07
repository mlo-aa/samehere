import { describe, expect, it, vi } from "vitest";
import { fundWallet } from "./fundWallet";

const G = "G" + "A".repeat(55);
const OTHER = "G" + "B".repeat(55);
const res = (status: number, body = "") => new Response(body, { status });
const bal = (xlm: string) => res(200, JSON.stringify({ balances: [{ asset_type: "native", balance: xlm }] }));
const run = (input: { linked: string | null; requested: string | null }, routes: { horizon?: Response | Error; friendbot?: Response | Error }, pay?: (to: string, xlm: string) => Promise<string>) => {
  const calls: string[] = [];
  const log = vi.fn();
  const fetcher = async (u: string) => {
    calls.push(u);
    const r = u.includes("horizon") ? routes.horizon : routes.friendbot;
    if (!r) throw new Error(`unexpected call ${u}`);
    if (r instanceof Error) throw r;
    return r;
  };
  return fundWallet({ userId: "u1", ...input }, { fetcher, log, pay }).then((out) => ({ out, calls, log }));
};

describe("fundWallet", () => {
  it("funds a NEW account named by the browser before it is linked (no wallet in the database yet)", async () => {
    const { out, calls } = await run({ linked: null, requested: G }, { horizon: res(404), friendbot: res(200) });
    expect(out).toEqual({ ok: true, funded: true, exists: false });
    expect(calls[0]).toContain(`/accounts/${G}`);
    expect(calls[1]).toContain("friendbot");
  });
  it("skips the faucet when the account already exists on the chain", async () => {
    const { out, calls } = await run({ linked: null, requested: G }, { horizon: res(200, "{}") });
    expect(out).toEqual({ ok: true, funded: false, exists: true });
    expect(calls).toHaveLength(1);
  });
  it("uses the linked wallet when the browser names none", async () => {
    const { out } = await run({ linked: G, requested: null }, { horizon: res(404), friendbot: res(200) });
    expect(out).toMatchObject({ ok: true, funded: true });
  });
  it("refuses another address once the person has a linked wallet, and a bad address", async () => {
    expect(await run({ linked: G, requested: OTHER }, {}).then((r) => r.out)).toMatchObject({ ok: false, status: 409, reason: "wallet_mismatch" });
    expect(await run({ linked: null, requested: "not-an-address" }, {}).then((r) => r.out)).toMatchObject({ ok: false, status: 400, reason: "bad_address" });
    expect(await run({ linked: null, requested: null }, {}).then((r) => r.out)).toMatchObject({ ok: false, reason: "bad_address" });
  });
  it("logs the exact cause of each failure", async () => {
    const a = await run({ linked: null, requested: G }, { horizon: new Error("socket hang up") });
    expect(a.out).toMatchObject({ ok: false, reason: "horizon_unreachable", code: "network_unavailable" });
    expect(a.log).toHaveBeenCalledWith("horizon_unreachable", expect.objectContaining({ detail: expect.stringContaining("socket hang up") }));
    const b = await run({ linked: null, requested: G }, { horizon: res(503) });
    expect(b.out).toMatchObject({ ok: false, reason: "horizon_error" });
    const c = await run({ linked: null, requested: G }, { horizon: res(404), friendbot: res(500, "boom") });
    expect(c.out).toMatchObject({ ok: false, reason: "friendbot_rejected", code: "faucet_unavailable" });
    expect(c.log).toHaveBeenCalledWith("friendbot_rejected", expect.objectContaining({ detail: expect.stringContaining("500: boom") }));
    const d = await run({ linked: null, requested: G }, { horizon: res(404), friendbot: new Error("timeout") });
    expect(d.out).toMatchObject({ ok: false, reason: "friendbot_unreachable" });
  });
  it("treats 'already funded' from friendbot as success (a race)", async () => {
    const { out } = await run({ linked: null, requested: G }, { horizon: res(404), friendbot: res(400, '{"detail":"account already funded"}') });
    expect(out).toEqual({ ok: true, funded: false, exists: true });
  });

  it("tops up an existing account with a low balance from the funder (Pollar accounts can exist with 0 XLM)", async () => {
    const pay = vi.fn(async () => "txhash");
    const { out } = await run({ linked: null, requested: G }, { horizon: bal("0.0000000") }, pay);
    expect(out).toEqual({ ok: true, funded: true, exists: true });
    expect(pay).toHaveBeenCalledWith(G, "10");
  });
  it("does not pay when the balance is already 5 XLM or more, or when no funder is configured", async () => {
    const pay = vi.fn(async () => "txhash");
    expect((await run({ linked: null, requested: G }, { horizon: bal("5.0000000") }, pay)).out).toEqual({ ok: true, funded: false, exists: true });
    expect(pay).not.toHaveBeenCalled();
    const none = await run({ linked: null, requested: G }, { horizon: bal("0.0000000") });
    expect(none.out).toEqual({ ok: true, funded: false, exists: true });
    expect(none.log).toHaveBeenCalledWith("low_balance_no_funder", expect.anything());
  });
  it("logs why the funder failed", async () => {
    const r = await run({ linked: null, requested: G }, { horizon: bal("1") }, async () => { throw new Error("op_underfunded"); });
    expect(r.out).toMatchObject({ ok: false, reason: "funder_failed", code: "faucet_unavailable" });
    expect(r.log).toHaveBeenCalledWith("funder_failed", expect.objectContaining({ detail: expect.stringContaining("op_underfunded") }));
  });
});
