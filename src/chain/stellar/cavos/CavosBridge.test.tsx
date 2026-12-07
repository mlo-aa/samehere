// @vitest-environment jsdom
// The bridge with a fake Cavos kit (the vault iframe and the enclave cannot run here). Pins down OUR side of the wallet: it is prepared once, the kit gets one
// frozen config, no passkey is involved, and the emailed recovery code is asked ONLY to create a wallet, to open it on a device with no key, or when the person
// chooses to protect an older wallet — never on a normal sign-in; and a code is handed to the kit as the proof for the SAME samehere identity.
import { act, cleanup, render } from "@testing-library/react";
import { useSyncExternalStore } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BridgeState } from "./CavosBridge";
import { CODE_ERROR_TEXT } from "./prepare";

const ADDRESS = "G" + "A".repeat(55);
const PROTECTED_MSG = "kit/stellar: this wallet is protected by recovery. Sign in again with Google, Apple or an email code to continue.";

type Wallet = { chain: "stellar"; address: string; create: () => Promise<void>; balance: () => Promise<bigint>; addTrustline: () => Promise<void>; signMessage: () => Promise<{ publicKey: string; signature: Uint8Array }>; signXdr: () => Promise<string> };
const kit = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  const k = {
    configs: [] as unknown[],
    create: vi.fn(async () => undefined), authorizeDevice: vi.fn(async () => undefined), submit: vi.fn(), clearAuthError: vi.fn(() => k.set({ authError: null })),
    sendOtp: vi.fn(async (_email: string) => undefined), verifyOtp: vi.fn(async (_email: string, _code: string) => ({})), consume: vi.fn(() => ({ idToken: "enclave.token.x" })),
    state: {} as Record<string, unknown>, snapshot: {} as Record<string, unknown>,
    set(p: Record<string, unknown>) { k.state = { ...k.state, ...p }; k.snapshot = k.build(); listeners.forEach((l) => l()); },
    build() { return { ...k.state, logout: () => undefined, authorizeDevice: k.authorizeDevice, clearAuthError: k.clearAuthError, submitSocialRecoveryToken: k.submit }; },
    subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l); }; },
  };
  return k;
});
vi.mock("@cavos/kit", () => ({ VaultClient: { attach: () => ({ loginStart: async () => ({}), loginVerify: async () => "", loginEnd: async () => undefined }) }, CavosAuth: class { sendOtp = kit.sendOtp; verifyOtp = kit.verifyOtp; consumeSocialRecoveryCredential = kit.consume; } }));
vi.mock("@cavos/kit/react", () => ({
  CavosProvider: ({ config, children }: { config: unknown; children: React.ReactNode }) => { kit.configs.push(config); return <>{children}</>; },
  useCavos: () => useSyncExternalStore(kit.subscribe, () => kit.snapshot, () => kit.snapshot),
}));
vi.mock("./prepare", async (orig) => ({ ...(await orig<typeof import("./prepare")>()), hasUsdcTrustline: async () => true }));
vi.mock("./config", async (orig) => ({ ...(await orig<typeof import("./config")>()), cavosConfig: () => ({ appId: "cav_test", appSalt: "salt", environment: "development", chains: ["stellar"], network: "testnet", deviceApproval: "enclave", socialRecovery: true }), cavosDebugEnabled: () => true, cavosRecoveryEnabled: () => true }));
const { default: CavosBridge } = await import("./CavosBridge");
const { clearMemo, clearRecoveryLog, getRecoveryLog } = await import("./recoveryLog");

const wallet = (): Wallet => ({ chain: "stellar", address: ADDRESS, create: kit.create, balance: async () => 100_000_000n, addTrustline: async () => undefined, signMessage: async () => ({ publicKey: "GK", signature: new Uint8Array([1, 2]) }), signXdr: async () => "xdr" });
const status = (over: Record<string, unknown> = {}) => ({ needsDeviceApproval: false, isUndeployed: false, isReady: true, hasPasskey: false, recovery: { protected: true, methods: ["social"] }, ...over });
const calls: string[] = [];
let linked: string | null = null;
beforeEach(() => {
  clearMemo(); clearRecoveryLog();
  kit.configs = []; for (const f of [kit.create, kit.authorizeDevice, kit.submit, kit.clearAuthError, kit.sendOtp, kit.verifyOtp, kit.consume]) f.mockClear();
  kit.verifyOtp.mockResolvedValue({}); kit.sendOtp.mockResolvedValue(undefined);
  kit.state = {}; kit.set({ wallet: null, session: null, authError: null, isLoading: false, walletStatus: status() });
  calls.length = 0; linked = null;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    calls.push(`${init?.method ?? "GET"} ${url}`);
    const body = url.endsWith("/api/wallet/link") && !init?.method ? { wallet: linked } : url.endsWith("/challenge") ? { message: "m", nonce: "n" } : {};
    return new Response(JSON.stringify(body), { status: 200 });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

const wait = (ms = 20) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
async function open() {
  const states: BridgeState[] = [];
  await act(async () => { render(<CavosBridge identity={{ userId: "user-1", email: "ana@org.test" }} getToken={async () => "jwt"} onState={(s) => states.push(s)} onLinked={() => undefined} />); });
  await wait();
  return { states, last: () => states.at(-1)! };
}

describe("a normal sign-in on a device that holds the key", () => {
  it("prepares the wallet once and signs, and never asks for a code or a passkey", async () => {
    kit.set({ wallet: wallet(), session: {}, walletStatus: status() });
    const { last } = await open();
    expect(last().phase).toBe("ready");
    expect(last().address).toBe(ADDRESS);
    expect(last().code).toBeNull();
    expect(kit.sendOtp).not.toHaveBeenCalled();
    expect(kit.authorizeDevice).not.toHaveBeenCalled();
    expect(calls.filter((c) => c.startsWith("POST /api/wallet/link"))).toHaveLength(1);
    expect(new Set(kit.configs).size).toBe(1); // one and the same frozen config
    expect(await last().port!.signTransaction("xdr")).toBeDefined();
    expect("enrollPasskey" in last()).toBe(false);
  });
});

describe("creating the wallet (first sign-in of an account)", () => {
  it("asks for the emailed code, sends it to the account's own email, and after the code the kit gets the enclave's proof for the same identity", async () => {
    kit.set({ authError: PROTECTED_MSG });
    const { last } = await open();
    expect(last().phase).toBe("needs_code");
    expect(last().error).toBeNull();
    expect(last().code).toMatchObject({ mode: "create", email: "ana@org.test", stage: "sent", error: null });
    expect(kit.sendOtp).toHaveBeenCalledTimes(1);
    expect(kit.sendOtp).toHaveBeenCalledWith("ana@org.test");
    await act(async () => { last().code!.verify("ab3-d4e f5g"); });
    await wait();
    expect(kit.verifyOtp).toHaveBeenCalledWith("ana@org.test", "AB3D4EF5G");
    expect(kit.submit).toHaveBeenCalledWith("enclave.token.x");
    expect(kit.clearAuthError).toHaveBeenCalled();
    // the kit reconnects with the proof: the wallet appears (undeployed), the bridge prepares it
    await act(async () => { kit.set({ authError: null, wallet: wallet(), session: {}, walletStatus: status({ isUndeployed: true, isReady: false }) }); });
    await wait(60);
    expect(kit.create).toHaveBeenCalledTimes(1);
    expect(last().phase).toBe("ready");
    expect(last().code).toBeNull();
  });
  it("shows a plain message for a wrong code and does not hand anything to the kit; Resend sends another code", async () => {
    kit.set({ authError: PROTECTED_MSG });
    const { last } = await open();
    kit.verifyOtp.mockRejectedValueOnce(new Error("enclave: invalid code"));
    await act(async () => { last().code!.verify("AAAAAAAAA"); });
    await wait();
    expect(last().code).toMatchObject({ stage: "sent", error: CODE_ERROR_TEXT.invalid });
    expect(kit.submit).not.toHaveBeenCalled();
    kit.verifyOtp.mockRejectedValueOnce(new Error("the code is expired"));
    await act(async () => { last().code!.verify("BBBBBBBBB"); });
    await wait();
    expect(last().code!.error).toBe(CODE_ERROR_TEXT.expired);
    await act(async () => { last().code!.resend(); });
    await wait();
    expect(kit.sendOtp).toHaveBeenCalledTimes(2);
    expect(last().code!.error).toBeNull();
  });
  it("a code that is too short is refused before anything is sent to the enclave", async () => {
    kit.set({ authError: PROTECTED_MSG });
    const { last } = await open();
    await act(async () => { last().code!.verify("ABC"); });
    expect(kit.verifyOtp).not.toHaveBeenCalled();
    expect(last().code!.error).toBe(CODE_ERROR_TEXT.invalid);
  });
  it("when the kit refuses the proof the person is told, can ask for a new code, and is not stuck on 'preparing'", async () => {
    kit.set({ authError: PROTECTED_MSG });
    const { last } = await open();
    await act(async () => { last().code!.verify("AB3D4EF5G"); });
    for (let i = 0; i < 40 && !kit.submit.mock.calls.length; i++) await wait(10); // the proof must have reached the kit before the kit can refuse it
    await wait();
    await act(async () => { kit.set({ authError: "kit/enclave: recovery rejected" }); });
    for (let i = 0; i < 20 && last().code?.error == null; i++) await wait(25); // the give-up is a timer: poll instead of guessing a delay
    expect(last().code).toMatchObject({ error: "The wallet did not accept the code. Ask for a new one and try again.", detail: expect.stringContaining("recovery rejected") });
    await wait(80);
    expect(kit.sendOtp).toHaveBeenCalledTimes(1); // it NEVER mails another code by itself
    expect(last().code!.error).not.toBeNull();     // and the error stays on screen
    await act(async () => { last().code!.resend(); });
    await wait();
    expect(kit.sendOtp).toHaveBeenCalledTimes(2);  // only the person's Resend does
  });
  it("when the kit connects but creating the wallet still asks for the proof, that is shown as a refusal and no code is mailed by itself", async () => {
    kit.create.mockRejectedValueOnce(new Error(PROTECTED_MSG));
    kit.set({ authError: PROTECTED_MSG });
    const { last } = await open();
    await act(async () => { last().code!.verify("AB3D4EF5G"); });
    for (let i = 0; i < 40 && !kit.submit.mock.calls.length; i++) await wait(10);
    await act(async () => { kit.set({ authError: null, wallet: wallet(), session: {}, walletStatus: status({ isUndeployed: true, isReady: false }) }); });
    for (let i = 0; i < 40 && !last().code?.error; i++) await wait(25);
    expect(last().code).toMatchObject({ error: "The wallet did not accept the code. Ask for a new one and try again." });
    expect(last().code!.detail).toMatch(/protected by recovery/);
    await wait(120);
    expect(kit.sendOtp).toHaveBeenCalledTimes(1);
    expect(last().code!.error).not.toBeNull();
  });
  it("a provider that is REMOUNTED after the code was sent never mails another one, and keeps showing the last error", async () => {
    kit.set({ authError: PROTECTED_MSG });
    const first = await open();
    expect(kit.sendOtp).toHaveBeenCalledTimes(1);
    await act(async () => { first.last().code!.verify("AB3D4EF5G"); });
    for (let i = 0; i < 40 && !kit.submit.mock.calls.length; i++) await wait(10);
    await act(async () => { kit.set({ authError: "kit/enclave: recovery rejected" }); });
    for (let i = 0; i < 40 && !first.last().code?.error; i++) await wait(25);
    cleanup(); // what the wallet watchdog does: a brand-new provider
    kit.set({ authError: PROTECTED_MSG });
    const second = await open();
    await wait(80);
    expect(kit.sendOtp).toHaveBeenCalledTimes(1);
    expect(second.last().code!.error).toBe("The wallet did not accept the code. Ask for a new one and try again.");
  });
  it("keeps the last [cavos] recovery lines (with the raw error) for the on-screen diagnostics", async () => {
    kit.set({ authError: PROTECTED_MSG });
    const { last } = await open();
    kit.verifyOtp.mockRejectedValueOnce(Object.assign(new Error("enclave: boom"), { code: "E_BOOM", status: 403 }));
    await act(async () => { last().code!.verify("AB3D4EF5G"); });
    await wait();
    const text = getRecoveryLog().join("\n");
    expect(text).toMatch(/asking Cavos to email a code/);
    expect(text).toMatch(/the code was rejected/);
    expect(text).toMatch(/E_BOOM/);
    expect(text).toMatch(/403/);
  });
  it("a failure that is NOT about recovery is still a normal failure with Retry (no code step)", async () => {
    kit.set({ authError: "Connecting timed out. Check your connection and try again." });
    const { last } = await open();
    expect(last().phase).toBe("failed");
    expect(last().code).toBeNull();
    expect(kit.sendOtp).not.toHaveBeenCalled();
  });
});

describe("opening an existing wallet on a new device", () => {
  it("asks for the code (not a passkey), says it is a new device, and prepares the wallet once the device is approved", async () => {
    linked = ADDRESS; // the account already has a wallet
    kit.set({ wallet: wallet(), session: {}, walletStatus: status({ needsDeviceApproval: true, isReady: false }) });
    const { last } = await open();
    expect(last().phase).toBe("needs_code");
    expect(last().code).toMatchObject({ mode: "device", email: "ana@org.test" });
    expect(kit.authorizeDevice).not.toHaveBeenCalled();
    expect(kit.sendOtp).toHaveBeenCalledTimes(1);
    await act(async () => { last().code!.verify("AB3D4EF5G"); });
    await wait();
    expect(kit.submit).toHaveBeenCalledWith("enclave.token.x");
    await act(async () => { kit.set({ wallet: wallet(), session: { again: true }, walletStatus: status() }); });
    await wait(60);
    expect(last().phase).toBe("ready");
    expect(last().address).toBe(ADDRESS); // the same address: the identity never changed
    expect(kit.create).not.toHaveBeenCalled();
  });
});

describe("a wallet made before recovery existed (this device holds the key)", () => {
  it("offers to protect it after a short wait, asks for the code only when the person chooses, and can be put off", async () => {
    vi.useFakeTimers();
    kit.set({ wallet: wallet(), session: {}, walletStatus: status({ recovery: { protected: false, methods: [] } }) });
    const states: BridgeState[] = [];
    await act(async () => { render(<CavosBridge identity={{ userId: "user-1", email: "ana@org.test" }} getToken={async () => "jwt"} onState={(s) => states.push(s)} onLinked={() => undefined} />); });
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    expect(states.at(-1)!.phase).toBe("ready");
    expect(states.at(-1)!.recoveryOffer).toBe(false); // the kit says "not protected" until its lookup answers: wait first
    await act(async () => { await vi.advanceTimersByTimeAsync(5_100); });
    expect(states.at(-1)!.recoveryOffer).toBe(true);
    expect(kit.sendOtp).not.toHaveBeenCalled();
    await act(async () => { states.at(-1)!.startRecovery(); });
    await act(async () => { await vi.advanceTimersByTimeAsync(50); });
    expect(states.at(-1)!.phase).toBe("ready"); // the wallet keeps working while the code is asked
    expect(states.at(-1)!.code).toMatchObject({ mode: "enroll" });
    expect(kit.sendOtp).toHaveBeenCalledTimes(1);
    await act(async () => { states.at(-1)!.code!.cancel!(); });
    expect(states.at(-1)!.code).toBeNull();
    expect(states.at(-1)!.recoveryOffer).toBe(false); // put off for this session
  });
  it("an already protected wallet gets no offer", async () => {
    vi.useFakeTimers();
    kit.set({ wallet: wallet(), session: {}, walletStatus: status() });
    const states: BridgeState[] = [];
    await act(async () => { render(<CavosBridge identity={{ userId: "user-1", email: "ana@org.test" }} getToken={async () => "jwt"} onState={(s) => states.push(s)} onLinked={() => undefined} />); });
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
    expect(states.at(-1)!.recoveryOffer).toBe(false);
  });
});
