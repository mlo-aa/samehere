// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/i18n/client";
import WalletCard, { shortAddress } from "./WalletCard";

const A = "GBJ247K4XAEQDT36SNDBUWATCK3PEJP5PCBG7UXIAED4XXRUJSHGOGYP";
const mount = (xlm: string | null, locale: "en" | "es" = "en") => render(<I18nProvider locale={locale}><WalletCard address={A} xlm={xlm} explorerUrl={`https://stellar.expert/explorer/testnet/account/${A}`} /></I18nProvider>);
afterEach(cleanup);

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
});
