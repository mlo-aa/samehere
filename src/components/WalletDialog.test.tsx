// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

const w = vi.hoisted(() => ({ state: {} as Record<string, unknown> }));
vi.mock("@/chain/stellar/passkey/PasskeyWallet", () => ({ useWallet: () => w.state }));
vi.mock("@/i18n/client", () => ({ useT: () => (s: string) => s }));
afterEach(cleanup);

async function mount(state: Record<string, unknown>) {
  w.state = { phase: "needs_passkey", mode: "open", start: vi.fn(), usePhone: vi.fn(), errorDetail: null, ...state };
  const { default: WalletDialog } = await import("./WalletDialog");
  return render(<WalletDialog />);
}

describe("WalletDialog", () => {
  it("shows nothing unless the wallet is waiting for a tap", async () => {
    const { container } = await mount({ phase: "ready" });
    expect(container.textContent).toBe("");
  });
  it("first time: one button creates the wallet, and there is no phone option", async () => {
    const start = vi.fn();
    await mount({ mode: "create", start });
    fireEvent.click(screen.getByTestId("wallet-dialog-start"));
    expect(start).toHaveBeenCalledOnce();
    expect(screen.queryByTestId("wallet-dialog-phone")).toBeNull();
  });
  it("another device: opens with the passkey, or with the phone (QR) when this device does not hold it", async () => {
    const start = vi.fn(); const usePhone = vi.fn();
    await mount({ mode: "open", start, usePhone });
    fireEvent.click(screen.getByTestId("wallet-dialog-phone"));
    expect(usePhone).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByTestId("wallet-dialog-start"));
    expect(start).toHaveBeenCalledOnce();
  });
});
