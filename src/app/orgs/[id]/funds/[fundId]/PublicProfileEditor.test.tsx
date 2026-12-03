// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/i18n/client";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/components/ui/Toaster", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn() }) }));
const { default: Editor } = await import("./PublicProfileEditor");

const calls = () => (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls as [string, RequestInit][];
const mount = () => render(<I18nProvider locale="en"><Editor orgId="o1" fundId="f1" isPublic={false} budget="" assetCode="USDC" photos={[{ id: "p1", url: "https://x/p.webp", caption: "Cena" }]} metrics={[{ value: "120", label: "people came" }]} /></I18nProvider>);
beforeEach(() => { vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({}) }))); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("fund public profile editor", () => {
  it("uploads a photo as multipart with its caption, and refuses one over 5 MB without calling the server", async () => {
    mount();
    fireEvent.change(screen.getByLabelText("Caption (optional)"), { target: { value: "La obra" } });
    const input = screen.getByLabelText("Add photo", { selector: "input" });
    await act(async () => { fireEvent.change(input, { target: { files: [new File([new Uint8Array(10)], "a.jpg", { type: "image/jpeg" })] } }); });
    await waitFor(() => expect(calls().length).toBe(1));
    const [url, init] = calls()[0];
    expect(url).toBe("/api/orgs/o1/funds/f1/photos");
    expect((init.body as FormData).get("caption")).toBe("La obra");
    await act(async () => { fireEvent.change(input, { target: { files: [new File([new Uint8Array(5_242_881)], "big.jpg", { type: "image/jpeg" })] } }); });
    expect(calls().length).toBe(1);
    expect(screen.getByRole("alert").textContent).toContain("5 MB");
  });
  it("removes a photo, saves metrics and the assigned amount, toggles visibility", async () => {
    mount();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Remove" })); });
    expect(calls()[0][0]).toBe("/api/orgs/o1/funds/f1/photos?photo=p1");
    expect(calls()[0][1].method).toBe("DELETE");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Save metrics" })); });
    expect(calls()[1][1].method).toBe("PUT");
    expect(JSON.parse(calls()[1][1].body as string)).toEqual({ metrics: [{ value: "120", label: "people came" }] });
    fireEvent.change(screen.getByLabelText(/Assigned amount/), { target: { value: "1500" } });
    await act(async () => { fireEvent.click(screen.getAllByRole("button", { name: "Save" })[0]); });
    expect(JSON.parse(calls()[2][1].body as string)).toEqual({ budget: "1500" });
    await act(async () => { fireEvent.click(screen.getByRole("switch")); });
    expect(JSON.parse(calls()[3][1].body as string)).toEqual({ publicProfile: true });
  });
  it("shows the metrics as editable rows capped at 6", () => {
    mount();
    for (let i = 0; i < 6; i++) { const add = screen.queryByRole("button", { name: "Add metric" }); if (add) fireEvent.click(add); }
    expect(screen.getAllByLabelText("Value")).toHaveLength(6);
    expect(screen.queryByRole("button", { name: "Add metric" })).toBeNull();
  });
});
