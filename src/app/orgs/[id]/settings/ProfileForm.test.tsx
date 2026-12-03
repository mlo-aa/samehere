// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/i18n/client";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/components/ui/Toaster", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn() }) }));
const { default: ProfileForm } = await import("./ProfileForm");

const mount = (initial = { name: "Orbit", description: "", logoUrl: null as string | null }, locale: "en" | "es" = "en") =>
  render(<I18nProvider locale={locale}><ProfileForm orgId="o1" initial={initial} /></I18nProvider>);
const saveBtn = () => screen.getByRole("button", { name: /^(Save|Guardar)$/ }) as HTMLButtonElement;
const file = (name: string, type: string, size = 10) => new File([new Uint8Array(size)], name, { type });
const calls = () => (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls as [string, RequestInit][];

beforeEach(() => {
  refresh.mockReset();
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({}) })));
  URL.createObjectURL = vi.fn(() => "blob:preview"); URL.revokeObjectURL = vi.fn();
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("community settings form", () => {
  it("starts with Save off, shows the initials fallback, and counts the description", () => {
    mount();
    expect(saveBtn().disabled).toBe(true);
    expect(within(screen.getByTestId("preview")).initials).toBe("O");
    fireEvent.change(screen.getByLabelText(/Description/), { target: { value: "Hello" } });
    expect(screen.getByText("5/280")).toBeTruthy();
    expect(saveBtn().disabled).toBe(false);
  });
  it("saves name and description with PATCH, and a chosen logo with POST multipart, previewing it first", async () => {
    mount();
    fireEvent.change(screen.getByLabelText("Community name"), { target: { value: "Orbit Plus" } });
    fireEvent.change(screen.getByLabelText(/Description/), { target: { value: "Neighbors" } });
    fireEvent.change(screen.getByLabelText("Choose image"), { target: { files: [file("logo.png", "image/png")] } });
    await waitFor(() => expect(screen.getByTestId("org-logo").getAttribute("src")).toBe("blob:preview"));
    await act(async () => { fireEvent.click(saveBtn()); });
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(calls()[0][0]).toBe("/api/orgs/o1/profile");
    expect(calls()[0][1].method).toBe("PATCH");
    expect(JSON.parse(calls()[0][1].body as string)).toEqual({ name: "Orbit Plus", description: "Neighbors", links: [] });
    expect(calls()[1][0]).toBe("/api/orgs/o1/logo");
    expect(calls()[1][1].method).toBe("POST");
    expect((calls()[1][1].body as FormData).get("file")).toBeInstanceOf(File);
  });
  it("the file picker offers only PNG, JPG and WebP (no SVG) and says so", () => {
    mount();
    expect(screen.getByLabelText("Choose image").getAttribute("accept")).toBe("image/png,image/jpeg,image/webp");
    expect(screen.getByText("PNG, JPG or WebP, up to 1 MB. We crop it to a square.")).toBeTruthy();
  });
  it("refuses a file over 1 MB before sending anything", async () => {
    mount();
    fireEvent.change(screen.getByLabelText("Choose image"), { target: { files: [file("big.png", "image/png", 1_048_577)] } });
    expect((await screen.findByRole("alert")).textContent).toBe("The image is too big. The maximum is 1 MB.");
    expect(saveBtn().disabled).toBe(true);
    expect(fetch).not.toHaveBeenCalled();
  });
  it("shows the server's reason when the upload is refused, in Spanish when the page is Spanish", async () => {
    (fetch as unknown as ReturnType<typeof vi.fn>).mockImplementation(async (url: string) => url.endsWith("/logo")
      ? { ok: false, json: async () => ({ error: "Use a PNG, JPG or WebP image." }) } : { ok: true, json: async () => ({}) });
    mount({ name: "Orbit", description: "", logoUrl: null }, "es");
    fireEvent.change(screen.getByLabelText("Elegir imagen"), { target: { files: [file("x.png", "image/png")] } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Guardar" })); });
    expect((await screen.findByRole("alert")).textContent).toBe("Usá una imagen PNG, JPG o WebP.");
  });
  it("Remove logo calls DELETE and goes back to the initials", async () => {
    mount({ name: "Orbit", description: "", logoUrl: "https://x.test/logo.png" });
    expect(screen.getByTestId("org-logo")).toBeTruthy();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Remove logo" })); });
    await waitFor(() => expect(screen.getByTestId("org-initials")).toBeTruthy());
    expect(calls()[0][0]).toBe("/api/orgs/o1/logo");
    expect(calls()[0][1].method).toBe("DELETE");
  });
  it("an empty name cannot be saved", () => {
    mount();
    fireEvent.change(screen.getByLabelText("Community name"), { target: { value: "  " } });
    expect(saveBtn().disabled).toBe(true);
  });
});

function within(root: HTMLElement) { return { initials: root.querySelector("[data-testid=org-initials]")?.textContent }; }

describe("links field", () => {
  it("sends the typed links, one per line, and enables Save when they change", async () => {
    mount();
    expect(saveBtn().disabled).toBe(true);
    fireEvent.change(screen.getByRole("textbox", { name: /Links/ }), { target: { value: "casa.org\ninstagram.com/casa\n" } });
    expect(saveBtn().disabled).toBe(false);
    await act(async () => { fireEvent.click(saveBtn()); });
    await waitFor(() => expect(calls().length).toBeGreaterThan(0));
    expect(JSON.parse(calls()[0][1].body as string).links).toEqual(["casa.org", "instagram.com/casa"]);
  });
});
