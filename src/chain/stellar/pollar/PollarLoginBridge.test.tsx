// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Keypair } from "@stellar/stellar-sdk";
import { I18nProvider } from "@/i18n/client";

const G = Keypair.random().publicKey();
const sdk = vi.hoisted(() => ({ p: {} as Record<string, unknown> }));
vi.mock("@pollar/react", () => ({ PollarProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>, usePollar: () => sdk.p, walletNotReadyReason: () => null }));
vi.mock("@pollar/react/styles.css", () => ({}));
const { default: PollarLoginBridge } = await import("./PollarLoginBridge");

const assign = vi.fn();
let calls: { url: string; body?: Record<string, unknown> }[];
function stub(reply: { ok: boolean; body: Record<string, unknown> } = { ok: true, body: { ok: true } }) {
  calls = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (url === "/api/auth/pollar/challenge") return { ok: true, json: async () => ({ nonce: "n1", message: "prove it" }) };
    return { ok: reply.ok, json: async () => reply.body };
  }));
}
function session(o: { authenticated?: boolean; provider?: string } = {}) {
  sdk.p = {
    isAuthenticated: o.authenticated ?? true,
    wallets: o.authenticated === false ? [] : [{ chain: "STELLAR", address: G, custody: "internal", provider: o.provider ?? "email" }],
    openLoginModal: vi.fn(), logout: vi.fn(async () => undefined), createWallet: vi.fn(async () => ({})),
    getClient: () => ({ getUserProfile: () => ({ mail: "Ana@Example.com" }), stellar: { sep53: { signMessage: vi.fn(async () => ({ signature: Buffer.from("sig").toString("base64") })) } } }),
  };
}
const mount = () => render(<I18nProvider locale="en"><PollarLoginBridge /></I18nProvider>);
const settle = async () => { for (let i = 0; i < 6; i++) await act(async () => { await new Promise((r) => setTimeout(r, 2)); }); };

beforeEach(() => {
  assign.mockClear(); localStorage.clear();
  Object.defineProperty(window, "location", { configurable: true, value: { ...window.location, search: "?next=%2Forgs%2Fabc", origin: "http://localhost:3000", assign } });
  stub();
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("one-step sign in", () => {
  it("without a Pollar session the button opens Pollar's email code window and nothing is sent to the server", () => {
    session({ authenticated: false });
    mount();
    fireEvent.click(screen.getByTestId("pollar-login"));
    expect((sdk.p.openLoginModal as ReturnType<typeof vi.fn>)).toHaveBeenCalledOnce();
    expect(calls).toEqual([]);
  });
  it("a Pollar session left in the browser never signs anyone in by itself: it offers to continue or to use another email", async () => {
    session();
    mount();
    await settle();
    expect(calls).toEqual([]);
    expect(screen.getByTestId("pollar-login").textContent).toBe("Continue as ana@example.com");
    fireEvent.click(screen.getByRole("button", { name: "Use another email" }));
    expect(sdk.p.logout).toHaveBeenCalledOnce();
  });
  it("on click the wallet signs the one-time challenge, the server is asked with email, wallet, signature and method, and the person goes to ?next", async () => {
    session({ provider: "email" });
    mount();
    fireEvent.click(screen.getByTestId("pollar-login"));
    await settle();
    expect(calls.map((c) => c.url)).toEqual(["/api/auth/pollar/challenge", "/api/auth/pollar"]);
    expect(calls[1].body).toMatchObject({ email: "ana@example.com", wallet: G, nonce: "n1", method: "email", signature: Buffer.from("sig").toString("base64") });
    expect(assign).toHaveBeenCalledWith("/orgs/abc");
  });
  it("when the server refuses, the reason is shown (in Spanish too) and nobody is redirected", async () => {
    stub({ ok: false, body: { error: "That email belongs to a different wallet. Sign in with the same method as the first time.", code: "wallet_mismatch" } });
    session({ provider: "google" });
    render(<I18nProvider locale="es"><PollarLoginBridge /></I18nProvider>);
    fireEvent.click(screen.getByTestId("pollar-login"));
    await settle();
    expect(screen.getByRole("alert").textContent).toContain("Ese correo pertenece a otra wallet");
    expect(assign).not.toHaveBeenCalled();
  });
  it("a `next` that is not a path of this site is ignored", async () => {
    Object.defineProperty(window, "location", { configurable: true, value: { ...window.location, search: "?next=https%3A%2F%2Fevil.test", origin: "http://localhost:3000", assign } });
    session();
    mount();
    fireEvent.click(screen.getByTestId("pollar-login"));
    await settle();
    expect(assign).toHaveBeenCalledWith("/"); // safeNext sends it to the home, which sends a signed-in person to the app
  });
});
