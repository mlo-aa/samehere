// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/i18n/client";

const state = vi.hoisted(() => ({ supported: true, rows: [] as unknown[], register: vi.fn(), enroll: vi.fn(), wallet: {} as Record<string, unknown> }));
vi.mock("@/chain/stellar/cavos/CavosWallet", () => ({ useCavosWallet: () => state.wallet }));
vi.mock("@/components/PasskeyButtons", () => ({ useSupportsPasskeys: () => state.supported, registerPasskey: () => state.register(), passkeyErrorText: (e: Error, t: (k: string) => string) => t(e.message) }));
vi.mock("@/components/ui/Toaster", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/lib/supabase/client", () => ({ createSupabaseBrowser: () => ({ from: () => ({ select: () => ({ limit: async () => ({ data: state.rows }) }) }) }) }));
const { default: PasskeyOffer, markPasskeyOfferPending } = await import("./PasskeyOffer");

const mount = () => render(<I18nProvider locale="en"><PasskeyOffer /></I18nProvider>);
beforeEach(() => { process.env.NEXT_PUBLIC_CAVOS_PASSKEY = "1"; vi.clearAllMocks(); window.sessionStorage.clear(); window.localStorage.clear(); state.supported = true; state.rows = []; state.register.mockResolvedValue(undefined); state.enroll.mockResolvedValue(undefined); state.wallet = { phase: "ready", passkeySupported: true, passkeyReady: false, enrollPasskey: state.enroll }; });
afterEach(() => { cleanup(); delete process.env.NEXT_PUBLIC_CAVOS_PASSKEY; });

describe("the one-time passkey offer", () => {
  it("shows nothing unless the visit came from a password sign-in", async () => {
    await act(async () => { mount(); });
    expect(screen.queryByTestId("passkey-offer")).toBeNull();
  });
  it("offers once after a password sign-in, and never again", async () => {
    markPasskeyOfferPending();
    await act(async () => { mount(); });
    expect(await screen.findByText("Create your passkey to sign in faster")).toBeTruthy();
    cleanup();
    markPasskeyOfferPending(); // a later sign-in: already offered in this browser
    await act(async () => { mount(); });
    expect(screen.queryByTestId("passkey-offer")).toBeNull();
  });
  it("can be skipped", async () => {
    markPasskeyOfferPending();
    await act(async () => { mount(); });
    fireEvent.click(await screen.findByRole("button", { name: "Not now" }));
    expect(screen.queryByTestId("passkey-offer")).toBeNull();
  });
  it("creates the passkey", async () => {
    markPasskeyOfferPending();
    await act(async () => { mount(); });
    await act(async () => { fireEvent.click(await screen.findByRole("button", { name: "Create passkey" })); });
    expect(state.register).toHaveBeenCalledOnce();
    expect(screen.queryByTestId("passkey-offer")).toBeNull();
  });
  it("is not shown to somebody who already has a passkey, or whose browser cannot do passkeys", async () => {
    state.rows = [{ id: "p1" }];
    markPasskeyOfferPending();
    await act(async () => { mount(); });
    expect(screen.queryByTestId("passkey-offer")).toBeNull();
    cleanup(); window.localStorage.clear(); state.rows = []; state.supported = false;
    markPasskeyOfferPending();
    await act(async () => { mount(); });
    expect(screen.queryByTestId("passkey-offer")).toBeNull();
  });
  it("also adds the wallet's passkey, with the same function as the wallet card (after the sign-in passkey)", async () => {
    markPasskeyOfferPending();
    await act(async () => { mount(); });
    await act(async () => { fireEvent.click(await screen.findByRole("button", { name: "Create passkey" })); });
    expect(state.register).toHaveBeenCalledOnce();
    expect(state.enroll).toHaveBeenCalledOnce();
  });
  it("does not touch the wallet's passkey when it is not ready or already has one", async () => {
    state.wallet = { phase: "preparing", passkeySupported: true, passkeyReady: false, enrollPasskey: state.enroll };
    markPasskeyOfferPending();
    await act(async () => { mount(); });
    await act(async () => { fireEvent.click(await screen.findByRole("button", { name: "Create passkey" })); });
    expect(state.enroll).not.toHaveBeenCalled();
  });
  it("never shows while NEXT_PUBLIC_CAVOS_PASSKEY is off (the code stays)", async () => {
    delete process.env.NEXT_PUBLIC_CAVOS_PASSKEY;
    markPasskeyOfferPending();
    await act(async () => { mount(); });
    expect(screen.queryByTestId("passkey-offer")).toBeNull();
  });
});
