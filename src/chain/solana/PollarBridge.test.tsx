// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PollarWalletState } from "./pollarWallet";

type W = { chain: string; address: string; provisioning?: string };
const sdk = vi.hoisted(() => ({
  p: {} as Record<string, unknown>,
  notReady: null as string | null,
}));
vi.mock("@pollar/react", () => ({
  PollarProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  usePollar: () => sdk.p,
  walletNotReadyReason: () => sdk.notReady,
}));

const { default: PollarBridge } = await import("./PollarBridge");

let last: PollarWalletState;
const mount = () => render(<PollarBridge apiKey="pub_testnet_x" onState={(s) => { last = s; }} />);
const SOLANA: W = { chain: "SOLANA", address: "SOLADDR" };
const STELLAR: W = { chain: "STELLAR", address: "GSTELLAR" };

function setSession(opts: { wallets?: W[]; authenticated?: boolean; configStatus?: string; createWallet?: () => Promise<unknown>; after?: W[] }) {
  let wallets = opts.wallets ?? [];
  sdk.p = {
    isAuthenticated: opts.authenticated ?? true, configStatus: opts.configStatus ?? "ready",
    get wallets() { return [...wallets]; },
    openLoginModal: vi.fn(), logout: vi.fn(), retryConfig: vi.fn(),
    createWallet: vi.fn(async () => { await opts.createWallet?.(); if (opts.after) wallets = opts.after; return {}; }),
    getClient: () => ({ getUserProfile: () => ({ mail: "Ana@Example.com" }), getWallets: () => (opts.after ?? wallets) }),
  };
}
const settle = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });

beforeEach(() => { sdk.notReady = null; });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("1. the SDK is not ready yet", () => {
  it("reports ready=false while Pollar's config is loading, so the screen can disable the button", () => {
    setSession({ authenticated: false, configStatus: "loading" });
    mount();
    expect(last.ready).toBe(false);
  });
  it("reports ready=true once the config is there (or failed: Pollar's own window shows the retry)", () => {
    setSession({ authenticated: false, configStatus: "ready" }); mount(); expect(last.ready).toBe(true); cleanup();
    setSession({ authenticated: false, configStatus: "error" }); mount(); expect(last.ready).toBe(true);
  });
});

describe("2. signed in with only a Solana wallet", () => {
  it("is 'missing', has no Stellar port, and createStellarWallet() creates it and reports 'creating' meanwhile, then 'ready'", async () => {
    let finish!: () => void;
    setSession({ wallets: [SOLANA], after: [SOLANA, { ...STELLAR, provisioning: "READY" }], createWallet: () => new Promise<void>((r) => { finish = r; }) });
    mount();
    expect(last.stellarStatus).toBe("missing");
    expect(last.stellarPort).toBeNull();
    expect(last.email).toBe("ana@example.com");
    act(() => last.createStellarWallet());
    expect(last.stellarStatus).toBe("creating");
    expect((sdk.p.createWallet as ReturnType<typeof vi.fn>)).toHaveBeenCalledTimes(1);
    await act(async () => { finish(); await Promise.resolve(); });
    await settle();
    expect(last.stellarStatus).toBe("ready");
  });
  it("an existing wallet whose Stellar account is still being set up is 'creating' and has no port yet", () => {
    sdk.notReady = "Your Stellar account is being prepared.";
    setSession({ wallets: [SOLANA, { ...STELLAR, provisioning: "CREATING" }] });
    mount();
    expect(last.stellarStatus).toBe("creating");
    expect(last.stellarAddress).toBeNull();
    expect(last.stellarPort).toBeNull();
  });
  it("a usable Stellar wallet gives the port", () => {
    setSession({ wallets: [SOLANA, { ...STELLAR, provisioning: "READY" }] });
    mount();
    expect(last.stellarStatus).toBe("ready");
    expect(last.stellarAddress).toBe("GSTELLAR");
    expect(last.stellarPort?.address).toBe("GSTELLAR");
  });
});

describe("3. it cannot work: a clear state instead of nothing", () => {
  it("provisioning FAILED is 'failed' (and keeps no port)", () => {
    sdk.notReady = "Your Stellar account could not be created.";
    setSession({ wallets: [SOLANA, { ...STELLAR, provisioning: "FAILED" }] });
    mount();
    expect(last.stellarStatus).toBe("failed");
    expect(last.stellarPort).toBeNull();
  });
  it("the app does not provision Stellar wallets (SDK_WALLET_PROVISIONING_DISABLED) is 'unavailable'", async () => {
    setSession({ wallets: [SOLANA], createWallet: async () => { throw Object.assign(new Error("disabled"), { code: "SDK_WALLET_PROVISIONING_DISABLED" }); } });
    mount();
    act(() => last.createStellarWallet());
    await settle();
    expect(last.stellarStatus).toBe("unavailable");
  });
  it("createWallet succeeds but the session never lists a Stellar wallet (not enabled for the app) is 'unavailable', after looking a few times", async () => {
    vi.useFakeTimers();
    setSession({ wallets: [SOLANA], after: [SOLANA] });
    mount();
    act(() => last.createStellarWallet());
    await act(async () => { await vi.advanceTimersByTimeAsync(500); });
    expect(last.stellarStatus).toBe("creating"); // still looking, not a verdict yet
    await act(async () => { await vi.advanceTimersByTimeAsync(4000); });
    expect(last.stellarStatus).toBe("unavailable");
  });
  it("a wallet that shows up a moment after createWallet resolves is accepted (no false 'unavailable')", async () => {
    vi.useFakeTimers();
    const listed: W[] = [SOLANA];
    setSession({ wallets: listed }); // the same array backs the SDK's list and getWallets(), so a push shows up in both
    mount();
    act(() => last.createStellarWallet());
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
    listed.push({ ...STELLAR, provisioning: "READY" });
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
    expect(last.stellarStatus).not.toBe("unavailable");
  });
  it("any other failure is 'failed', and trying again goes through 'creating' again", async () => {
    setSession({ wallets: [SOLANA], createWallet: async () => { throw new Error("network"); } });
    mount();
    act(() => last.createStellarWallet());
    await settle();
    expect(last.stellarStatus).toBe("failed");
    act(() => last.createStellarWallet());
    expect(last.stellarStatus).toBe("creating");
    await settle();
  });
  it("signed out is 'signed_out'", () => {
    setSession({ authenticated: false });
    mount();
    expect(last.stellarStatus).toBe("signed_out");
  });
});

describe("4. waiting too long, and Pollar's own words", () => {
  it("exposes walletNotReadyReason while the account is being prepared, and times out into 'timeout' with a retry", async () => {
    vi.useFakeTimers();
    sdk.notReady = "Your Stellar account is being prepared.";
    setSession({ wallets: [SOLANA, { ...STELLAR, provisioning: "CREATING" }] });
    mount();
    expect(last.stellarStatus).toBe("creating");
    expect(last.stellarReason).toBe("Your Stellar account is being prepared.");
    await act(async () => { await vi.advanceTimersByTimeAsync(44_000); });
    expect(last.stellarStatus).toBe("creating");
    await act(async () => { await vi.advanceTimersByTimeAsync(2_000); });
    expect(last.stellarStatus).toBe("timeout");
    expect(last.stellarPort).toBeNull();
  });
  it("a retry after the timeout goes back to 'creating' and restarts the clock", async () => {
    vi.useFakeTimers();
    sdk.notReady = "Your Stellar account is being prepared.";
    setSession({ wallets: [SOLANA, { ...STELLAR, provisioning: "CREATING" }], after: [SOLANA, { ...STELLAR, provisioning: "CREATING" }] });
    mount();
    await act(async () => { await vi.advanceTimersByTimeAsync(46_000); });
    expect(last.stellarStatus).toBe("timeout");
    act(() => last.createStellarWallet());
    expect(last.stellarStatus).toBe("creating");
  });
});

describe("5. Pollar's config failed to load", () => {
  it("reports configError and retryConfig calls the SDK's retryConfig", () => {
    setSession({ authenticated: false, configStatus: "error" });
    mount();
    expect(last.ready).toBe(true);
    expect(last.configError).toBe(true);
    act(() => last.retryConfig());
    expect((sdk.p.retryConfig as ReturnType<typeof vi.fn>)).toHaveBeenCalledTimes(1);
  });
  it("is not an error while loading or once ready", () => {
    setSession({ authenticated: false, configStatus: "ready" });
    mount();
    expect(last.configError).toBe(false);
  });
});

describe("6. late results never touch the wrong attempt or an unmounted screen", () => {
  it("an old createWallet() that fails after a retry started does not overwrite the retry's state", async () => {
    const rejects: ((e: Error) => void)[] = []; const resolves: (() => void)[] = [];
    let call = 0;
    const list: W[] = [SOLANA];
    setSession({ wallets: list }); // the same array backs the SDK's list and getWallets()
    (sdk.p as { createWallet: unknown }).createWallet = vi.fn(() => new Promise<unknown>((res, rej) => {
      if (call++ === 0) rejects.push(rej); else resolves.push(() => { list.push({ ...STELLAR, provisioning: "READY" }); res({}); });
    }));
    mount();
    act(() => last.createStellarWallet());          // attempt 1
    act(() => last.createStellarWallet());          // retry while attempt 1 is still running
    await act(async () => { rejects[0](new Error("old failure")); await Promise.resolve(); });
    await settle();
    expect(last.stellarStatus).toBe("creating");    // the old failure and its finally were ignored
    await act(async () => { resolves[0](); await Promise.resolve(); });
    await settle();
    expect(last.stellarStatus).toBe("ready");
  });
  it("after unmount nothing is reported and no timer is left polling", async () => {
    vi.useFakeTimers();
    setSession({ wallets: [SOLANA], after: [SOLANA] });
    const view = mount();
    act(() => last.createStellarWallet());
    await act(async () => { await vi.advanceTimersByTimeAsync(1100); }); // inside the polling pause
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    view.unmount();
    const seen = last;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(last).toBe(seen);                         // no state was reported after the screen went away
    expect(vi.getTimerCount()).toBe(0);              // the polling pause and the timeout were cleared
    expect(errors).not.toHaveBeenCalled();           // and no "state update on an unmounted component"
    errors.mockRestore();
  });
});
