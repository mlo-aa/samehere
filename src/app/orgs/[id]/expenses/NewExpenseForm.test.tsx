// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/i18n/client";
import NewExpenseForm from "./NewExpenseForm";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/components/ui/Toaster", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }) }));
vi.mock("@/lib/supabase/client", () => ({ createSupabaseBrowser: () => ({}) }));

const G = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
let payoutStatus = "ok";
const funds = [{ id: "f1", name: "Fund" }];
const mount = (locale: "en" | "es" = "en", chain: "stellar" | "solana" = "stellar") =>
  render(<I18nProvider locale={locale}><NewExpenseForm orgId="o1" funds={funds} decimals={7} assetCode="USDC" chain={chain} /></I18nProvider>);
const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => {
  payoutStatus = "ok";
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url.startsWith("/api/fx")) return { ok: true, json: async () => ({ rate: "0.002", source: "open.er-api.com", date: "2026-12-02" }) };
    if (url.includes("payout-check")) return { ok: true, json: async () => ({ valid: true, status: payoutStatus }) };
    return { ok: true, json: async () => ({}) };
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("New spending request", () => {
  it("validates while typing: a wrong amount is flagged at once, with no network name and no 'minimum units'", async () => {
    mount();
    expect(screen.getByText("Amount to pay (USDC)")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/devnet|testnet|minimum units/i);
    type(/^Amount to pay/, "1,5");
    expect(await screen.findByText("Use numbers like 1000 or 1000.50")).toBeTruthy();
    type(/^Amount to pay/, "1.12345678");
    expect(await screen.findByText("Too many decimals (max 7)")).toBeTruthy();
    type(/^Amount to pay/, "12.5");
    expect(screen.queryByText("Too many decimals (max 7)")).toBeNull();
  });

  it("accepts a valid Stellar G address and says nothing", async () => {
    mount();
    type("Wallet address to pay", G);
    await new Promise((r) => setTimeout(r, 600));
    expect(screen.queryByText(/not a valid Stellar address/)).toBeNull();
  });

  it("rejects a Solana-looking address on a Stellar organization, as the user types", async () => {
    mount();
    type("Wallet address to pay", "11111111111111111111111111111111");
    expect(await screen.findByText(/not a valid Stellar address/)).toBeTruthy();
  });

  it("a missing trustline or account is a warning, never 'invalid address'", async () => {
    payoutStatus = "no_trustline";
    mount();
    type("Wallet address to pay", G);
    expect(await screen.findByText(/no USDC trustline yet/)).toBeTruthy();
    expect(screen.queryByText(/not a valid Stellar address/)).toBeNull();
    payoutStatus = "no_account";
  });

  it("a receipt in CRC shows the converted amount with its source and date, and 'Use this amount' fills the amount to pay", async () => {
    mount();
    type("Currency", "CRC");
    type(/^Amount on the receipt$/, "3100");
    expect(await screen.findByText(/Source: open\.er-api\.com, 2026-12-02/)).toBeTruthy();
    expect(await screen.findByText(/≈ 6.2 USDC/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Use this amount" }));
    expect((screen.getByLabelText(/^Amount to pay/) as HTMLInputElement).value).toBe("6.2");
  });

  it("the rate is editable and the preview follows it", async () => {
    mount();
    type("Currency", "CRC");
    type(/^Amount on the receipt$/, "3100");
    await screen.findByText(/≈ 6.2 USDC/);
    fireEvent.change(screen.getByLabelText("Exchange rate in USDC per CRC"), { target: { value: "0.001" } });
    expect(await screen.findByText(/≈ 3.1 USDC/)).toBeTruthy();
    expect(screen.getByText(/Rate edited by you/)).toBeTruthy();
  });

  it("when the rate source fails nothing is blocked and the form says so", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, json: async () => ({}) })));
    mount();
    type("Currency", "CRC");
    expect(await screen.findByText(/No exchange rate available right now/)).toBeTruthy();
    type(/^Amount on the receipt$/, "3100");
    expect(screen.queryByText(/≈/)).toBeNull();
    expect((screen.getByRole("button", { name: "Send request" }) as HTMLButtonElement).disabled).toBe(true); // still needs the file etc., but not because of the rate
  });

  it("the difference warning compares in USDC: 3100 CRC converted to 6.2 against 10 requested", async () => {
    mount();
    type("Currency", "CRC");
    type(/^Amount on the receipt$/, "3100");
    await screen.findByText(/≈ 6.2 USDC/);
    type(/^Amount to pay/, "10");
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("6.2 USDC"));
  });

  it("speaks Spanish too", async () => {
    mount("es");
    expect(screen.getByText("Monto a pagar (USDC)")).toBeTruthy();
    type("Dirección de la wallet a pagar", "nope");
    expect(await screen.findByText(/no es una dirección Stellar válida/)).toBeTruthy();
    type("Moneda", "CRC");
    expect(await screen.findByText(/Fuente: open\.er-api\.com/)).toBeTruthy();
  });
  it("the AI reading fills the empty receipt fields", async () => {
    const f = vi.mocked(fetch);
    f.mockImplementation((async (url: string) => {
      if (String(url).includes("receipts/read")) return { ok: true, json: async () => ({ status: "ok", suggestion: { provider: "Café Sol", amountUnits: "123450000", currency: "USD", date: "2026-12-01", category: "food", confidence: 0.8 } }) };
      if (String(url).startsWith("/api/fx")) return { ok: true, json: async () => ({ rate: "1", source: "x", date: "2026-12-02" }) };
      return { ok: true, json: async () => ({ valid: true, status: "ok" }) };
    }) as never);
    mount();
    fireEvent.change(screen.getByLabelText("Receipt file"), { target: { files: [new File([new Uint8Array([1])], "r.png", { type: "image/png" })] } });
    expect(await screen.findByText(/Suggested by AI/)).toBeTruthy();
    expect((screen.getByLabelText("Provider") as HTMLInputElement).value).toBe("Café Sol");
    expect((screen.getByLabelText("Receipt date") as HTMLInputElement).value).toBe("2026-12-01");
  });
});
