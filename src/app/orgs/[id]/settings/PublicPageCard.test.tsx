// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/i18n/client";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/components/ui/Toaster", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn() }) }));
const { default: PublicPageCard } = await import("./PublicPageCard");

const calls = () => (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls as [string, RequestInit][];
const mount = (enabled: boolean, locale: "en" | "es" = "en") => render(
  <I18nProvider locale={locale}><PublicPageCard orgId="o1" orgName="Casa" initial={{ enabled, slug: enabled ? "casa-ab12" : null }} funds={[{ id: "f1", name: "Evento", isPublic: false }]} /></I18nProvider>,
);
beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => ({ ok: true, json: async () => (url.includes("public-page") ? { enabled: true, slug: "casa-ab12" } : { publicProfile: true }) })));
  Object.assign(navigator, { clipboard: { writeText: vi.fn(async () => undefined) } });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("public profile card", () => {
  it("is off by default: says the page does not exist and offers no link", () => {
    mount(false);
    expect(screen.getByText("It is off: the page does not exist for anyone.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Copy link" })).toBeNull();
  });
  it("turning it on shows the link with Copy link and Share", async () => {
    mount(false);
    await act(async () => { fireEvent.click(screen.getByRole("switch", { name: "Public profile" })); });
    await waitFor(() => expect(screen.getByRole("button", { name: "Copy link" })).toBeTruthy());
    expect(calls()[0][0]).toBe("/api/orgs/o1/public-page");
    expect(JSON.parse(calls()[0][1].body as string)).toEqual({ enabled: true });
    expect((screen.getByLabelText("Public profile link") as HTMLInputElement).value).toMatch(/\/c\/casa-ab12$/);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Copy link" })); });
    expect(navigator.clipboard.writeText).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Share" })).toBeTruthy();
  });
  it("marks a fund public one by one", async () => {
    mount(true);
    await act(async () => { fireEvent.click(screen.getByRole("switch", { name: "Evento: Public" })); });
    await waitFor(() => expect(calls().some(([u]) => u === "/api/orgs/o1/funds/f1/public")).toBe(true));
    expect(JSON.parse(calls().find(([u]) => u.endsWith("/public"))![1].body as string)).toEqual({ publicProfile: true });
  });
  it("speaks Spanish", () => {
    mount(true, "es");
    expect(screen.getByText("Perfil público")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Copiar link" })).toBeTruthy();
  });
});
