// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { I18nProvider } from "@/i18n/client";
import PwaSetup, { InstallPrompt, SNOOZE_MS, isSnoozed, resetInstallStore } from "./PwaSetup";

const KEY = "samehere.install-dismissed-at";
const mount = (blocked = false) => render(<I18nProvider locale="es"><PwaSetup /><InstallPrompt blocked={blocked} /></I18nProvider>);
const fireInstall = () => act(() => { const e = new Event("beforeinstallprompt", { cancelable: true }); Object.assign(e, { prompt: async () => undefined, userChoice: Promise.resolve({ outcome: "dismissed" }) }); window.dispatchEvent(e); });
beforeEach(() => { localStorage.clear(); resetInstallStore(); window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia; });
afterEach(cleanup);

describe("InstallPrompt", () => {
  it("snooze window is 30 days", () => {
    expect(isSnoozed(String(1000), 1000 + SNOOZE_MS - 1)).toBe(true);
    expect(isSnoozed(String(1000), 1000 + SNOOZE_MS)).toBe(false);
    expect(isSnoozed(null, 5)).toBe(false);
  });
  it("shows when the browser offers the install, and 'Ahora no' hides it and stores the time", () => {
    mount(); fireInstall();
    expect(screen.getByRole("region", { name: "Instalar app" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Ahora no" }));
    expect(screen.queryByRole("region", { name: "Instalar app" })).toBeNull();
    expect(Number(localStorage.getItem(KEY))).toBeGreaterThan(0);
  });
  it("stays hidden within 30 days of 'Ahora no', and comes back after", () => {
    localStorage.setItem(KEY, String(Date.now() - 29 * 86400000));
    mount(); fireInstall();
    expect(screen.queryByRole("region", { name: "Instalar app" })).toBeNull();
    cleanup(); resetInstallStore();
    localStorage.setItem(KEY, String(Date.now() - 31 * 86400000));
    mount(); fireInstall();
    expect(screen.getByRole("region", { name: "Instalar app" })).toBeTruthy();
  });
  it("is hidden while something else is asking for attention (blocked)", () => {
    mount(true); fireInstall();
    expect(screen.queryByRole("region", { name: "Instalar app" })).toBeNull();
  });
  it("PwaSetup alone renders nothing (the layout no longer shows a banner on every page)", () => {
    const { container } = render(<I18nProvider locale="es"><PwaSetup /></I18nProvider>); fireInstall();
    expect(container.textContent).toBe("");
  });
});
