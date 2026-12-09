// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/i18n/client";

const w = vi.hoisted(() => ({ state: {} as Record<string, unknown> }));
vi.mock("@/chain/stellar/pollar/PollarWallet", () => ({ useWallet: () => w.state }));
const { default: WalletPreparing } = await import("./WalletPreparing");
const mount = (state: Record<string, unknown>, locale: "en" | "es" = "en", props: { compact?: boolean } = {}) => {
  w.state = { address: null, port: null, step: null, error: null, retry: vi.fn(), ...state };
  return render(<I18nProvider locale={locale}><WalletPreparing {...props} /></I18nProvider>);
};
afterEach(cleanup);

describe("WalletPreparing", () => {
  it("says it is preparing the wallet (Spanish: Preparando tu wallet…)", () => {
    mount({ phase: "preparing", step: "connect" }, "es");
    expect(screen.getByRole("status").textContent).toBe("Preparando tu wallet…");
  });
  it("on failure shows a plain sentence and a retry button that retries", () => {
    const retry = vi.fn();
    mount({ phase: "failed", error: "We could not prepare your wallet. Try again.", retry }, "es");
    expect(screen.getByRole("alert").textContent).toContain("No pudimos preparar tu wallet");
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(retry).toHaveBeenCalledOnce();
  });
  it("another login method: says which one to use, and offers to sign out instead of Retry", () => {
    const logout = vi.fn(); const switchMethod = vi.fn();
    mount({ phase: "failed", error: "You signed in with another method. Sign in with Google, as the first time.", wrongMethod: true, logout, switchMethod }, "es");
    expect(screen.getByRole("alert").textContent).toContain("Entraste con otro método. Entrá con Google, como la primera vez.");
    expect(screen.queryByRole("button", { name: "Reintentar" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Usar el otro método" }));
    expect(switchMethod).toHaveBeenCalledOnce();
    expect(logout).not.toHaveBeenCalled();
  });
  it("shows The error code in the banner only when the state carries one (the bridge sets it outside production)", () => {
    mount({ phase: "failed", error: "We could not prepare your wallet. Try again.", errorCode: "IDENTITY_TOKEN_REJECTED" });
    expect(screen.getByTestId("wallet-error-code").textContent).toBe("[IDENTITY_TOKEN_REJECTED]");
    cleanup();
    mount({ phase: "failed", error: "We could not prepare your wallet. Try again.", errorCode: null });
    expect(screen.queryByTestId("wallet-error-code")).toBeNull();
  });
  it("shows The wallet's real \"code: message\" on screen when the state carries it (previews only: the bridge leaves it null in production)", () => {
    mount({ phase: "failed", error: "We could not prepare your wallet. Try again.", errorDetail: "unknown: kit/stellar: this wallet is protected by recovery." });
    expect(screen.getByTestId("wallet-debug").textContent).toBe("unknown: kit/stellar: this wallet is protected by recovery.");
    cleanup();
    mount({ phase: "failed", error: "We could not prepare your wallet. Try again.", errorDetail: null });
    expect(screen.queryByTestId("wallet-debug")).toBeNull();
  });
  it("shows nothing when ready or signed out, and stays quiet without settings in compact mode", () => {
    for (const phase of ["ready", "signed_out"]) { const { container } = mount({ phase }); expect(container.textContent).toBe(""); cleanup(); }
    expect(mount({ phase: "off" }, "en", { compact: true }).container.textContent).toBe("");
  });
  it("asks to open the wallet when the wallet service has no session, with a button that opens it", () => {
    const openLogin = vi.fn();
    mount({ phase: "needs_login", openLogin }, "es");
    expect(screen.getByTestId("wallet-needs-login").textContent).toContain("Abrir mi wallet");
    fireEvent.click(screen.getByRole("button", { name: "Abrir mi wallet" }));
    expect(openLogin).toHaveBeenCalledOnce();
  });
  it("says wallets are not set up when the app has no Pollar settings", () => {
    mount({ phase: "off" });
    expect(screen.getByRole("status").textContent).toMatch(/not set up/);
  });
});
