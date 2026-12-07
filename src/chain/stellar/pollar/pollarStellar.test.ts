import { describe, expect, it, vi } from "vitest";
import { classifyCreateError, stellarStatusOf, waitForStellarWallet, type StellarStatusInput } from "./pollarStellar";

const base: StellarStatusInput = { authenticated: true, wallet: null, notReady: false, creating: false, unavailable: false, createFailed: false };

describe("stellarStatusOf", () => {
  it("no session is signed_out; a session without a STELLAR wallet is missing (the Solana-only login)", () => {
    expect(stellarStatusOf({ ...base, authenticated: false })).toBe("signed_out");
    expect(stellarStatusOf(base)).toBe("missing");
  });
  it("while the wallet is being created, or its account is still being set up, it is creating", () => {
    expect(stellarStatusOf({ ...base, creating: true })).toBe("creating");
    expect(stellarStatusOf({ ...base, wallet: { provisioning: "CREATING" }, notReady: true })).toBe("creating");
  });
  it("a usable wallet is ready; provisioning FAILED is failed even if it has an address", () => {
    expect(stellarStatusOf({ ...base, wallet: { provisioning: "READY" } })).toBe("ready");
    expect(stellarStatusOf({ ...base, wallet: {} })).toBe("ready"); // older sessions carry no provisioning field
    expect(stellarStatusOf({ ...base, wallet: { provisioning: "FAILED" }, notReady: true })).toBe("failed");
  });
  it("after a failed attempt: unavailable when the app cannot create it, failed otherwise", () => {
    expect(stellarStatusOf({ ...base, unavailable: true })).toBe("unavailable");
    expect(stellarStatusOf({ ...base, createFailed: true })).toBe("failed");
  });
  it("classifies createWallet errors by Pollar's code", () => {
    expect(classifyCreateError({ code: "SDK_WALLET_PROVISIONING_DISABLED" })).toBe("unavailable");
    expect(classifyCreateError({ code: "SDK_WALLET_PROVISIONING_UNSUPPORTED" })).toBe("unavailable");
    expect(classifyCreateError({ code: "NETWORK" })).toBe("failed");
    expect(classifyCreateError(new Error("boom"))).toBe("failed");
    expect(classifyCreateError(null)).toBe("failed");
  });
});

describe("timeout and polling", () => {
  it("creating past the limit is timeout, for a fresh create and for a wallet still being set up; a usable wallet never times out", () => {
    expect(stellarStatusOf({ ...base, creating: true, timedOut: true })).toBe("timeout");
    expect(stellarStatusOf({ ...base, wallet: { provisioning: "CREATING" }, notReady: true, timedOut: true })).toBe("timeout");
    expect(stellarStatusOf({ ...base, wallet: { provisioning: "READY" }, timedOut: true })).toBe("ready");
    expect(stellarStatusOf({ ...base, wallet: { provisioning: "FAILED" }, notReady: true, timedOut: true })).toBe("failed");
  });
  it("waitForStellarWallet answers at once when it is there, retries with a pause, and gives up after the attempts", async () => {
    const sleep = vi.fn(async () => undefined);
    expect(await waitForStellarWallet(() => [{ chain: "STELLAR" }], { sleep })).toBe(true);
    expect(sleep).not.toHaveBeenCalled();
    let n = 0;
    expect(await waitForStellarWallet(() => (++n < 3 ? [{ chain: "SOLANA" }] : [{ chain: "STELLAR" }]), { attempts: 4, delayMs: 10, sleep })).toBe(true);
    expect(sleep).toHaveBeenCalledTimes(2);
    sleep.mockClear();
    expect(await waitForStellarWallet(() => [{ chain: "SOLANA" }], { attempts: 3, delayMs: 10, sleep })).toBe(false);
    expect(sleep).toHaveBeenCalledTimes(2); // no pause after the last look
  });
  it("an aborted signal stops the waiting at once: no more looks, and the pause ends early", async () => {
    const ac = new AbortController();
    const look = vi.fn(() => [{ chain: "SOLANA" }]);
    const p = waitForStellarWallet(look, { attempts: 5, delayMs: 60_000, signal: ac.signal }); // the real pause would last a minute
    await Promise.resolve();
    ac.abort();
    expect(await p).toBe(false);
    expect(look).toHaveBeenCalledTimes(1);
    expect(await waitForStellarWallet(look, { signal: ac.signal })).toBe(false); // already aborted: it does not even look
    expect(look).toHaveBeenCalledTimes(1);
  });
});
