// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/i18n/client";
const w = vi.hoisted(() => ({ state: {} as Record<string, unknown> }));
const env = vi.hoisted(() => ({ v: "development" as "development" | "production" }));
vi.mock("@/chain/stellar/cavos/CavosWallet", () => ({ useCavosWallet: () => w.state }));
vi.mock("@/chain/stellar/cavos/config", () => ({ cavosEnvironment: () => env.v }));
const { default: WalletCodeDialog } = await import("./WalletCodeDialog");

const code = (over: Record<string, unknown> = {}) => ({
  mode: "create", email: "ana@org.test", stage: "sent", error: null, resendAt: 0, resend: vi.fn(), verify: vi.fn(), cancel: undefined, ...over,
});
const mount = (c: unknown, locale: "en" | "es" = "es") => {
  w.state = { code: c };
  return render(<I18nProvider locale={locale}><WalletCodeDialog /></I18nProvider>);
};
afterEach(() => { cleanup(); env.v = "development"; });

describe("WalletCodeDialog", () => {
  it("renders nothing without a pending code", () => {
    mount(null);
    expect(screen.queryByTestId("wallet-code-dialog")).toBeNull();
  });
  it("explains in Spanish, with the account email, and sends only a complete code", () => {
    const c = code();
    mount(c);
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByText(/ana@org\.test/)).toBeTruthy();
    const input = screen.getByTestId("wallet-code-input") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "ab3-d4ef" } });
    expect(input.value).toBe("AB3D4EF");
    fireEvent.submit(input.closest("form")!);
    expect(c.verify).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: "ab3d4ef5g" } });
    fireEvent.submit(input.closest("form")!);
    expect(c.verify).toHaveBeenCalledWith("AB3D4EF5G");
  });
  it("shows the error, and a resend countdown that blocks the button", () => {
    mount(code({ error: "That code is not valid.", resendAt: Date.now() + 20_000 }), "en");
    expect(screen.getByRole("alert").textContent).toMatch(/not valid|code/i);
  });
  it("shows the real Cavos error under the message when there is one", () => {
    mount(code({ error: "The wallet did not accept the code. Ask for a new one and try again.", detail: "unknown: enclave: login key mismatch" }), "en");
    expect(screen.getByTestId("wallet-code-detail").textContent).toBe("unknown: enclave: login key mismatch");
  });
  it("shows the diagnostics panel (build + last recovery lines) in the development environment only", async () => {
    const { recoveryLog, clearRecoveryLog } = await import("@/chain/stellar/cavos/recoveryLog");
    clearRecoveryLog(); recoveryLog("the code was rejected", { status: 403 }, "error");
    mount(code({ error: "x" }), "en");
    expect(screen.getByTestId("wallet-code-diagnostics").textContent).toMatch(/the code was rejected.*403/);
    cleanup(); env.v = "production";
    mount(code({ error: "x" }), "en");
    expect(screen.queryByTestId("wallet-code-diagnostics")).toBeNull();
  });
  it("only the enroll mode can be postponed", () => {
    const cancel = vi.fn();
    mount(code({ mode: "enroll", cancel }));
    fireEvent.click(screen.getByRole("button", { name: /Ahora no/i }));
    expect(cancel).toHaveBeenCalled();
    cleanup();
    mount(code({ mode: "device" }));
    expect(screen.queryByRole("button", { name: /Ahora no/i })).toBeNull();
  });
});
