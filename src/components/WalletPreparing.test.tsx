// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/i18n/client";

const w = vi.hoisted(() => ({ state: {} as Record<string, unknown> }));
vi.mock("@/chain/stellar/passkey/PasskeyWallet", () => ({ useWallet: () => w.state }));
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
  it("shows the raw error on screen when the state carries it (previews only: the bridge leaves it null in production)", () => {
    mount({ phase: "failed", error: "We could not prepare your wallet. Try again.", errorDetail: "NotAllowedError: the request is not allowed" });
    expect(screen.getByTestId("wallet-debug").textContent).toBe("NotAllowedError: the request is not allowed");
    cleanup();
    mount({ phase: "failed", error: "We could not prepare your wallet. Try again.", errorDetail: null });
    expect(screen.queryByTestId("wallet-debug")).toBeNull();
  });
  it("shows nothing when ready or signed out, and stays quiet without settings in compact mode", () => {
    for (const phase of ["ready", "signed_out"]) { const { container } = mount({ phase }); expect(container.textContent).toBe(""); cleanup(); }
    expect(mount({ phase: "off" }, "en", { compact: true }).container.textContent).toBe("");
  });
  it("says wallets are not set up when wallets are off", () => {
    mount({ phase: "off" });
    expect(screen.getByRole("status").textContent).toMatch(/not set up/);
  });
});
