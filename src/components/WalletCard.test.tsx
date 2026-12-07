// @vitest-environment jsdom
import { walletPasskeyErrorText } from "@/components/PasskeyButtons";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/i18n/client";
const w = vi.hoisted(() => ({ state: {} as Record<string, unknown> }));
vi.mock("@/chain/stellar/cavos/CavosWallet", () => ({ useCavosWallet: () => w.state }));
const { default: WalletCard, shortAddress } = await import("./WalletCard");

const A = "GBJ247K4XAEQDT36SNDBUWATCK3PEJP5PCBG7UXIAED4XXRUJSHGOGYP";
const mount = (xlm: string | null, locale: "en" | "es" = "en", wallet: Record<string, unknown> = {}) => {
  w.state = { phase: "ready", passkeySupported: false, passkeyReady: false, enrollPasskey: vi.fn().mockResolvedValue(undefined), ...wallet };
  return render(<I18nProvider locale={locale}><WalletCard address={A} xlm={xlm} explorerUrl={`https://stellar.expert/explorer/testnet/account/${A}`} /></I18nProvider>);
};
beforeEach(() => { process.env.NEXT_PUBLIC_CAVOS_PASSKEY = "1"; });
afterEach(() => { cleanup(); delete process.env.NEXT_PUBLIC_CAVOS_PASSKEY; });

describe("WalletCard", () => {
  it("shows the short address, the XLM balance and the stellar.expert link", () => {
    mount("10.5");
    expect(screen.getByTestId("wallet-address").textContent).toBe(shortAddress(A));
    expect(screen.getByTestId("wallet-address").getAttribute("title")).toBe(A);
    expect(screen.getByTestId("wallet-balance").textContent).toBe("10.5 XLM (test)");
    expect(screen.getByRole("link").getAttribute("href")).toBe(`https://stellar.expert/explorer/testnet/account/${A}`);
  });
  it("copies the FULL address", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    mount("0");
    fireEvent.click(screen.getByRole("button"));
    expect(writeText).toHaveBeenCalledWith(A);
    expect(await screen.findByText("Copied")).toBeTruthy();
  });
  it("says so when the balance is not available, in Spanish too", () => {
    mount(null, "es");
    expect(screen.getByTestId("wallet-balance").textContent).toBe("Saldo no disponible");
  });
  it("offers 'Add passkey' when the device supports it and the wallet has none; shows loading, success and Cavos' real error", async () => {
    let resolve!: () => void;
    const enroll = vi.fn(() => new Promise<void>((r) => { resolve = r; }));
    mount("1", "en", { passkeySupported: true, enrollPasskey: enroll });
    fireEvent.click(screen.getByRole("button", { name: "Add passkey" }));
    expect(enroll).toHaveBeenCalledOnce();
    expect((await screen.findByRole("button", { name: "Working..." })).getAttribute("aria-busy")).toBe("true");
    resolve();
    expect((await screen.findAllByText("Passkey active")).length).toBeGreaterThan(0);
  });
  it("shows the real error when adding the passkey fails", async () => {
    mount("1", "en", { passkeySupported: true, enrollPasskey: vi.fn().mockRejectedValue(new Error("kit/vault: passkey PRF not supported")) });
    fireEvent.click(screen.getByRole("button", { name: "Add passkey" }));
    expect((await screen.findByRole("alert")).textContent).toBe("We could not add your passkey. Try again. [kit/vault: passkey PRF not supported]");
  });
  it("explains the vault's 'invalid ghash tag' in plain words (and in Spanish), keeping the raw text only on previews", async () => {
    mount("1", "es", { passkeySupported: true, enrollPasskey: vi.fn().mockRejectedValue(new Error("aes/gcm: invalid ghash tag")) });
    fireEvent.click(screen.getByRole("button", { name: "Agregar passkey" }));
    const text = (await screen.findByRole("alert")).textContent ?? "";
    expect(text).toContain("la llave de la wallet guardada en este dispositivo no coincide con su registro");
    expect(text).toContain("[aes/gcm: invalid ghash tag]");
    expect(walletPasskeyErrorText(new Error("aes/gcm: invalid ghash tag"), (k) => k, false)).not.toContain("ghash"); // production: never the raw text
  });
  it("says 'Passkey active' when the wallet already has one, and hides the button when unsupported or not ready", () => {
    mount("1", "es", { passkeySupported: true, passkeyReady: true });
    expect(screen.getByText("Passkey activa")).toBeTruthy();
    cleanup();
    mount("1", "en", { passkeySupported: false });
    expect(screen.queryByTestId("wallet-passkey")).toBeNull();
    cleanup();
    mount("1", "en", { passkeySupported: true, phase: "preparing" });
    expect(screen.queryByTestId("wallet-passkey")).toBeNull();
  });
  it("hides the passkey block while NEXT_PUBLIC_CAVOS_PASSKEY is off (the code stays)", () => {
    delete process.env.NEXT_PUBLIC_CAVOS_PASSKEY;
    mount("1", "en", { passkeySupported: true });
    expect(screen.queryByTestId("wallet-passkey")).toBeNull();
    expect(screen.getByTestId("wallet-card")).toBeTruthy();
  });
  describe("wallet state lives inside the card (never a banner)", () => {
    const mountNoAddress = (state: Record<string, unknown>, locale: "en" | "es" = "es") => {
      w.state = { passkeySupported: false, passkeyReady: false, retry: vi.fn(), step: null, error: null, errorCode: null, ...state };
      return render(<I18nProvider locale={locale}><WalletCard address={null} xlm={null} explorerUrl={null} /></I18nProvider>);
    };
    it("preparing: a small status line inside 'Tu wallet'", () => {
      mountNoAddress({ phase: "preparing", step: "connect" });
      expect(screen.getByRole("region", { name: "Tu wallet" }).contains(screen.getByTestId("wallet-preparing"))).toBe(true);
      expect(screen.getByTestId("wallet-preparing").textContent).toBe("Preparando tu wallet…");
    });
    it("failed: one line with a 'Reintentar' link that retries", () => {
      const retry = vi.fn();
      mountNoAddress({ phase: "failed", error: "We could not prepare your wallet. Try again.", retry });
      const line = screen.getByTestId("wallet-error");
      expect(screen.getByRole("region", { name: "Tu wallet" }).contains(line)).toBe(true);
      expect(line.textContent).toContain("No pudimos preparar tu wallet");
      fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
      expect(retry).toHaveBeenCalledOnce();
    });
    it("failed: the debug line with Cavos' real error is inside the card too (phones have no console)", () => {
      mountNoAddress({ phase: "failed", error: "We could not prepare your wallet. Try again.", errorDetail: "unknown: sign in again" });
      expect(screen.getByTestId("wallet-card").contains(screen.getByTestId("cavos-debug"))).toBe(true);
    });
    it("renders nothing without an address when signed out, off or ready", () => {
      for (const phase of ["signed_out", "off", "ready"]) { const { container } = mountNoAddress({ phase }); expect(container.textContent).toBe(""); cleanup(); }
    });
    it("keeps the address and shows the failure line too when the wallet is known but the browser could not open it", () => {
      mount("1", "es", { phase: "failed", error: "We could not prepare your wallet. Try again.", retry: vi.fn() });
      expect(screen.getByTestId("wallet-address")).toBeTruthy();
      expect(screen.getByTestId("wallet-error")).toBeTruthy();
    });
  });
});
