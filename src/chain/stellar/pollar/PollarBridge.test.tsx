// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Keypair } from "@stellar/stellar-sdk";
import type { BridgeState } from "./PollarBridge";
import { USDC_TRUSTLINE } from "./prepare";

type W = { chain: string; address: string; provisioning?: string };
const sdk = vi.hoisted(() => ({ p: {} as Record<string, unknown>, notReady: null as string | null }));
vi.mock("@pollar/react", () => ({
  PollarProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  usePollar: () => sdk.p,
  walletNotReadyReason: () => sdk.notReady,
}));
vi.mock("@pollar/react/styles.css", () => ({}));
// stellar-sdk's transaction builder does not run in the jsdom realm (Buffer/Uint8Array mismatch); trustline.test.ts covers it in node.
const trust = vi.hoisted(() => ({ add: vi.fn(async (_a: string, sign: (x: string) => Promise<string>) => { await sign("TRUSTLINE_XDR"); }) }));
vi.mock("./trustline", () => ({ addUsdcTrustline: trust.add }));

const { default: PollarBridge } = await import("./PollarBridge");

const G = Keypair.random().publicKey();
const STELLAR: W = { chain: "STELLAR", address: G, provisioning: "READY" };
let last: BridgeState;
const onLinked = vi.fn();
const mount = (email = "ana@example.com") => render(<PollarBridge email={email} onState={(s) => { last = s; }} onLinked={onLinked} />);
const settle = async () => { for (let i = 0; i < 6; i++) await act(async () => { await new Promise((r) => setTimeout(r, 2)); }); };

function setSession(o: { wallets?: W[]; authenticated?: boolean; mail?: string; createWallet?: () => Promise<unknown>; configStatus?: string }) {
  let wallets = o.wallets ?? [];
  sdk.p = {
    isAuthenticated: o.authenticated ?? true, configStatus: o.configStatus ?? "ready",
    get wallets() { return [...wallets]; },
    openLoginModal: vi.fn(), logout: vi.fn(async () => undefined), retryConfig: vi.fn(),
    createWallet: vi.fn(async () => { await o.createWallet?.(); wallets = [STELLAR]; return {}; }),
    getClient: () => ({
      getUserProfile: () => ({ mail: o.mail ?? "Ana@Example.com" }), getWallets: () => wallets,
      signTx: vi.fn(async (xdr: string) => ({ status: "signed", signedXdr: `signed:${xdr}` })),
      stellar: { sep53: { signMessage: vi.fn(async () => ({ signature: Buffer.from("sig").toString("base64") })) } },
    }),
  };
}

const horizon = (native = "100.0000000", withUsdc = true) => ({ ok: true, status: 200, json: async () => ({ sequence: "1", balances: [{ asset_type: "native", balance: native }, ...(withUsdc ? [{ asset_code: USDC_TRUSTLINE.code, asset_issuer: USDC_TRUSTLINE.issuer }] : [])] }) });
let calls: string[];
let posted: Record<string, unknown>[];
function stubFetch(over: { linkReply?: { ok: boolean; status: number; body: Record<string, string> }; fund?: { ok: boolean; status: number; body: Record<string, string> }; linked?: string | null; linkedMethod?: string | null; native?: string } = {}) {
  calls = []; posted = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    calls.push(`${init?.method ?? "GET"} ${url}`);
    if (url.includes("horizon-testnet")) return horizon(over.native);
    if (url === "/api/wallet/fund") { const f = over.fund ?? { ok: true, status: 200, body: {} }; return { ok: f.ok, status: f.status, json: async () => f.body }; }
    if (url === "/api/wallet/link" && (init?.method ?? "GET") === "GET") return { ok: true, status: 200, json: async () => ({ wallet: over.linked === undefined ? G : over.linked, method: over.linkedMethod ?? null }) };
    if (url === "/api/wallet/challenge") return { ok: true, status: 200, json: async () => ({ nonce: "n1", message: "prove it" }) };
    if (url === "/api/wallet/link") { posted.push(JSON.parse(String(init?.body))); const r = over.linkReply ?? { ok: true, status: 200, body: { wallet: G } }; return { ok: r.ok, status: r.status, json: async () => r.body }; }
    return { ok: false, status: 404, json: async () => ({}) };
  }));
}

beforeEach(() => { trust.add.mockClear(); sdk.notReady = null; onLinked.mockClear(); localStorage.clear(); stubFetch(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("signing in to the wallet", () => {
  it("with no Pollar session the phase is needs_login, and openLogin opens Pollar's window", () => {
    setSession({ authenticated: false });
    mount();
    expect(last.phase).toBe("needs_login");
    last.openLogin();
    expect(sdk.p.openLoginModal).toHaveBeenCalledOnce();
  });
  it("while Pollar's config loads the wallet is preparing, not asking for a login", () => {
    setSession({ authenticated: false, configStatus: "loading" });
    mount();
    expect(last.phase).toBe("preparing");
  });
  it("a Pollar config error is a failure with a retry that retries the config", () => {
    setSession({ authenticated: false, configStatus: "error" });
    mount();
    expect(last.phase).toBe("failed");
    last.retry();
    expect(sdk.p.retryConfig).toHaveBeenCalledOnce();
  });
});

describe("another person's wallet session", () => {
  it("a session with a different email is closed, forgotten and never shown as ready", async () => {
    localStorage.setItem("pollar:pub_testnet_k:session", "{}");
    localStorage.setItem("pollar:pub_testnet_k:dpopNonce", "n");
    localStorage.setItem("keep", "1");
    setSession({ wallets: [STELLAR], mail: "other@example.com" });
    mount();
    await settle();
    expect(last.phase).toBe("needs_login");
    expect(last.address).toBeNull();
    expect(last.port).toBeNull();
    expect(sdk.p.logout).toHaveBeenCalled();
    expect(localStorage.getItem("pollar:pub_testnet_k:session")).toBeNull();
    expect(localStorage.getItem("pollar:pub_testnet_k:dpopNonce")).toBeNull();
    expect(localStorage.getItem("keep")).toBe("1");
  });
  it("the same email (any case) is accepted", async () => {
    setSession({ wallets: [STELLAR], mail: "ANA@example.com" });
    mount();
    await settle();
    expect(sdk.p.logout).not.toHaveBeenCalled();
    expect(last.address).toBe(G);
  });
});

describe("logout", () => {
  it("closes the Pollar session and deletes its keys from this browser", async () => {
    localStorage.setItem("pollar:pub_testnet_k:session", "{}");
    setSession({ wallets: [STELLAR] });
    mount();
    await settle();
    last.logout();
    await settle();
    expect(sdk.p.logout).toHaveBeenCalled();
    expect(localStorage.getItem("pollar:pub_testnet_k:session")).toBeNull();
  });
});

describe("preparing the wallet", () => {
  it("a person without a Stellar wallet gets one created, once", async () => {
    setSession({ wallets: [] });
    mount();
    await settle();
    expect(sdk.p.createWallet).toHaveBeenCalledTimes(1);
    await settle();
    expect(sdk.p.createWallet).toHaveBeenCalledTimes(1);
  });
  it("a usable wallet that is already funded, with USDC and linked is ready with a port, and nothing is re-linked", async () => {
    setSession({ wallets: [STELLAR] });
    mount();
    await settle();
    expect(last.phase).toBe("ready");
    expect(last.address).toBe(G);
    expect(last.port?.address).toBe(G);
    expect(calls).not.toContain("POST /api/wallet/fund");
    expect(calls).not.toContain("POST /api/wallet/link");
    expect(onLinked).not.toHaveBeenCalled();
  });
  it("a new wallet is funded, gets its USDC trustline signed by Pollar, and is linked with a SEP-53 signature (then the page refreshes)", async () => {
    stubFetch({ native: "0.0000000", linked: null });
    const inner = globalThis.fetch as unknown as (u: string, i?: RequestInit) => Promise<unknown>;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => (url.includes("horizon-testnet") ? (calls.push(`GET ${url}`), horizon("0.0000000", false)) : inner(url, init)))); // Horizon: no USDC trustline yet
    setSession({ wallets: [STELLAR] });
    mount();
    await settle();
    expect(calls).toContain("POST /api/wallet/fund");
    expect(trust.add).toHaveBeenCalledWith(G, expect.any(Function));
    expect(calls).toContain("POST /api/wallet/challenge");
    expect(calls).toContain("POST /api/wallet/link");
    expect(last.phase).toBe("ready");
    expect(onLinked).toHaveBeenCalledOnce();
  });
  it("a failed funding shows the faucet sentence with a retry that runs it again", async () => {
    stubFetch({ native: "0.0000000", fund: { ok: false, status: 502, body: { code: "faucet_failed" } } });
    setSession({ wallets: [STELLAR] });
    mount();
    await settle();
    expect(last.phase).toBe("failed");
    expect(last.error).toBe("The test faucet did not answer. Try again in a moment.");
    expect(last.port).toBeNull();
    stubFetch({ native: "100.0000000" });
    await act(async () => { last.retry(); });
    await settle();
    expect(last.phase).toBe("ready");
  });
  it("provisioning FAILED is a failure that retry turns into a new create attempt", async () => {
    sdk.notReady = "Your Stellar account could not be created.";
    setSession({ wallets: [{ ...STELLAR, provisioning: "FAILED" }] });
    mount();
    await settle();
    expect(last.phase).toBe("failed");
    expect(last.port).toBeNull();
    await act(async () => { last.retry(); });
    expect(sdk.p.createWallet).toHaveBeenCalledTimes(1);
  });
});

describe("the account is linked to ANOTHER wallet than the one Pollar gives now", () => {
  it("asks the server to replace the link (new SEP-53 challenge, replace: true) BEFORE funding, then the wallet is ready and the page refreshes", async () => {
    stubFetch({ linked: "GOLDWALLET" });
    setSession({ wallets: [STELLAR] });
    mount();
    await settle();
    expect(calls.indexOf("POST /api/wallet/challenge")).toBeGreaterThan(-1);
    expect(posted).toHaveLength(1);
    expect(posted[0]).toMatchObject({ wallet: G, nonce: "n1", replace: true });
    expect(last.phase).toBe("ready");
    expect(onLinked).toHaveBeenCalledOnce();
  });
  it("when the old wallet is a member of a shared account it says so (and never calls it a faucet problem)", async () => {
    stubFetch({ linked: "GOLDWALLET", linkReply: { ok: false, status: 409, body: { error: "member", code: "wallet_is_member" } } });
    setSession({ wallets: [STELLAR] });
    mount();
    await settle();
    expect(last.phase).toBe("failed");
    expect(last.error).toBe("You signed in with another method. Sign in with the same method as the first time.");
    expect(last.wrongMethod).toBe(true);
    expect(last.error).not.toMatch(/faucet/);
    expect(calls).not.toContain("POST /api/wallet/fund");
  });
  it("when the server knows the method that linked the old wallet, it names it", async () => {
    stubFetch({ linked: "GOLDWALLET", linkReply: { ok: false, status: 409, body: { error: "member", code: "wallet_is_member", linkedMethod: "google" } } });
    setSession({ wallets: [{ ...STELLAR, custody: "internal", provider: "email" } as W] });
    mount();
    await settle();
    expect(last.error).toBe("You signed in with another method. Sign in with Google, as the first time.");
    expect(last.wrongMethod).toBe(true);
    expect(posted[0]).toMatchObject({ replace: true, method: "email" }); // the rule is untouched: the server still decides whether the link may be replaced
  });
});

describe("one sign-in method", () => {
  it("a session with a method that is neither the configured one nor the one that linked the wallet stops before linking or funding", async () => {
    stubFetch({ linked: "GOLDWALLET", linkedMethod: "google" });
    setSession({ wallets: [{ ...STELLAR, custody: "internal", provider: "github" } as W] });
    mount();
    await settle();
    expect(last.phase).toBe("failed");
    expect(last.error).toBe("You signed in with another method. Sign in with Google, as the first time.");
    expect(last.wrongMethod).toBe(true);
    expect(calls.filter((c) => c.startsWith("POST"))).toEqual([]);
  });
  it("the method that linked the wallet keeps working even if it is not the configured one", async () => {
    stubFetch({ linked: null, linkedMethod: null });
    setSession({ wallets: [{ ...STELLAR, custody: "internal", provider: "email" } as W] });
    mount();
    await settle();
    expect(posted.at(-1)).toMatchObject({ wallet: G, method: "email" }); // the first link records the method
    expect(last.wrongMethod).toBeFalsy();
  });
});

describe("old rows with no login method (NULL)", () => {
  const google = () => setSession({ wallets: [{ ...STELLAR, custody: "internal", provider: "google" } as W] });
  it("same wallet, Google (not the default method): accepted and the method is backfilled", async () => {
    stubFetch({ linked: G, linkedMethod: null });
    google();
    mount();
    await settle();
    expect(last.phase).toBe("ready");
    expect(last.wrongMethod).toBeFalsy();
    expect(posted).toHaveLength(1);
    expect(posted[0]).toMatchObject({ wallet: G, method: "google" });
    expect(posted[0]).not.toHaveProperty("replace");
  });
  it("same wallet, the default email method: accepted and backfilled too", async () => {
    stubFetch({ linked: G, linkedMethod: null });
    setSession({ wallets: [{ ...STELLAR, custody: "internal", provider: "email" } as W] });
    mount();
    await settle();
    expect(last.phase).toBe("ready");
    expect(posted[0]).toMatchObject({ wallet: G, method: "email" });
  });
  it("a failed backfill never blocks the wallet", async () => {
    stubFetch({ linked: G, linkedMethod: null, linkReply: { ok: false, status: 500, body: { error: "boom" } } });
    google();
    mount();
    await settle();
    expect(last.phase).toBe("ready");
  });
  it("a recorded method is not rewritten when the wallet already matches", async () => {
    stubFetch({ linked: G, linkedMethod: "google" });
    google();
    mount();
    await settle();
    expect(last.phase).toBe("ready");
    expect(posted).toEqual([]);
  });
  it("another wallet that is a member: 'sign in with the same method as the first time', no default-method text", async () => {
    stubFetch({ linked: "GOLDWALLET", linkedMethod: null, linkReply: { ok: false, status: 409, body: { error: "member", code: "wallet_is_member" } } });
    setSession({ wallets: [{ ...STELLAR, custody: "internal", provider: "email" } as W] });
    mount();
    await settle();
    expect(last.wrongMethod).toBe(true);
    expect(last.error).toBe("You signed in with another method. Sign in with the same method as the first time.");
  });
  it("no linked wallet: the default method still applies to new users", async () => {
    stubFetch({ linked: null, linkedMethod: null });
    google();
    mount();
    await settle();
    expect(last.wrongMethod).toBe(true);
    expect(last.error).toBe("You signed in with another method. Sign in with the email code, as the first time.");
    expect(posted).toEqual([]);
  });
});

describe("switching method", () => {
  it("switchMethod really signs out of Pollar, forgets its keys, clears the error and reopens the modal", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      localStorage.setItem("pollar:pub_testnet_k:session", "{}");
      stubFetch({ linked: "GOLDWALLET", linkReply: { ok: false, status: 409, body: { error: "member", code: "wallet_is_member" } } });
      setSession({ wallets: [STELLAR] });
      mount();
      await settle();
      expect(last.wrongMethod).toBe(true);
      await act(async () => { last.switchMethod?.(); });
      expect(sdk.p.logout).toHaveBeenCalled();
      expect(localStorage.getItem("pollar:pub_testnet_k:session")).toBeNull();
      expect(last.wrongMethod).toBeFalsy();
      await act(async () => { await vi.advanceTimersByTimeAsync(400); });
      expect(sdk.p.openLoginModal).toHaveBeenCalledOnce();
    } finally { vi.useRealTimers(); }
  });
  it("Retry on a wrong-method error does the same thing instead of re-running the check", async () => {
    stubFetch({ linked: "GOLDWALLET", linkReply: { ok: false, status: 409, body: { error: "member", code: "wallet_is_member" } } });
    setSession({ wallets: [STELLAR] });
    mount();
    await settle();
    await act(async () => { last.retry(); });
    expect(sdk.p.logout).toHaveBeenCalled();
  });
});

describe("the port", () => {
  it("signs a transaction through Pollar and returns the signed XDR", async () => {
    setSession({ wallets: [STELLAR] });
    mount();
    await settle();
    expect(await last.port?.signTransaction("AAAA")).toBe("signed:AAAA");
    expect(Buffer.from((await last.port?.signMessage(new TextEncoder().encode("hi"))) ?? []).toString()).toBe("sig");
  });
});
