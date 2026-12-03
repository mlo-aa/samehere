// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/i18n/client";

const pollar = vi.hoisted(() => ({ state: {} as Record<string, unknown>, openLogin: vi.fn(), create: vi.fn(), retryConfig: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/components/ui/Toaster", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/components/PendingInviteNotice", () => ({ default: () => null }));
vi.mock("@/chain/solana/pollarWallet", () => ({
  PollarWalletProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  pollarConfigured: true,
  usePollarWallet: () => pollar.state,
}));

const base = () => ({
  configured: true, ready: true, signedIn: true, address: "SOLADDR", email: "ana@example.com", stellarAddress: null, stellarPort: null,
  stellarStatus: "missing", stellarReason: null, configError: false, retryConfig: pollar.retryConfig,
  openLogin: pollar.openLogin, logout: vi.fn(), createStellarWallet: pollar.create, port: null,
});
const mount = async (statuses: unknown[] = [{ orgId: "o1", chain: "stellar", stage: "needs_wallet" }]) => {
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ statuses }) })));
  const { default: Flow } = await import("./AdminInviteFlow");
  const { I18nProvider: P } = await import("@/i18n/client");
  return render(<P locale="en"><Flow email="ana@example.com" /></P>);
};
void I18nProvider;

beforeEach(() => { vi.resetModules(); pollar.openLogin.mockReset(); pollar.create.mockReset(); pollar.retryConfig.mockReset(); pollar.state = base(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("admin invitation with a Solana-only Pollar session", () => {
  it("offers to create the Stellar account instead of leaving it out, and the click creates it", async () => {
    await mount();
    expect(screen.getByText("Solana")).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: "Create my Stellar account" }));
    expect(pollar.create).toHaveBeenCalledTimes(1);
    expect(pollar.openLogin).not.toHaveBeenCalled();
  });
  it("a Solana invitation never asks for a Stellar account, but a Stellar one does (once the invitations are known)", async () => {
    const view = await mount([{ orgId: "o1", chain: "solana", stage: "needs_wallet" }]);
    await screen.findByRole("status"); // the invitation status arrived
    expect(screen.queryByRole("button", { name: "Create my Stellar account" })).toBeNull();
    view.unmount(); vi.resetModules();
    await mount([{ orgId: "o1", chain: "solana", stage: "needs_wallet" }, { orgId: "o2", chain: "stellar", stage: "needs_wallet" }]);
    expect(await screen.findByRole("button", { name: "Create my Stellar account" })).toBeTruthy();
  });
  it("shows the same states as the create screen: creating (with Pollar's reason), failed with retry, unavailable", async () => {
    pollar.state = { ...base(), stellarStatus: "creating", stellarReason: "Your Stellar account is being prepared." };
    const { unmount } = await mount();
    expect((await screen.findAllByRole("status"))[0].textContent).toContain("Creating your account…");
    expect(screen.getByText("Your Stellar account is being prepared.")).toBeTruthy();
    unmount(); vi.resetModules();
    pollar.state = { ...base(), stellarStatus: "failed" };
    const second = await mount();
    expect((await screen.findByRole("alert")).textContent).toContain("We could not set up your Stellar account. Try again.");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(pollar.create).toHaveBeenCalledTimes(1);
    second.unmount(); vi.resetModules();
    pollar.state = { ...base(), stellarStatus: "unavailable" };
    await mount();
    expect((await screen.findByRole("alert")).textContent).toBe("Stellar accounts are not available in this app yet.");
  });
  it("signed out with Pollar's config failing: a retry that calls retryConfig (not the sign-in)", async () => {
    pollar.state = { ...base(), signedIn: false, address: null, email: null, stellarStatus: "signed_out", configError: true };
    await mount();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(pollar.retryConfig).toHaveBeenCalledTimes(1);
    expect(pollar.openLogin).not.toHaveBeenCalled();
  });
});
