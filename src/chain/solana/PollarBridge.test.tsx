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
    get wallets() { return wallets; },
    openLoginModal: vi.fn(), logout: vi.fn(),
    createWallet: vi.fn(async () => { await opts.createWallet?.(); if (opts.after) wallets = opts.after; return {}; }),
    getClient: () => ({ getUserProfile: () => ({ mail: "Ana@Example.com" }), getWallets: () => (opts.after ?? wallets) }),
  };
}
const settle = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });

beforeEach(() => { sdk.notReady = null; });
afterEach(cleanup);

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
  it("createWallet succeeds but the session still has no Stellar wallet (Stellar not enabled for the app) is 'unavailable'", async () => {
    setSession({ wallets: [SOLANA], after: [SOLANA] });
    mount();
    act(() => last.createStellarWallet());
    await settle();
    expect(last.stellarStatus).toBe("unavailable");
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
