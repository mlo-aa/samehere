// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/i18n/client";

const assign = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: (...a: unknown[]) => assign(...a), refresh: vi.fn() }) }));
const { default: AcceptInvite } = await import("./AcceptInvite");
const calls = () => (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls as [string, RequestInit][];
const mount = (props: Partial<Parameters<typeof AcceptInvite>[0]> = {}) => render(<I18nProvider locale="es"><AcceptInvite input="ABCD2345" maskedEmail={null} signedInAs={null} {...props} /></I18nProvider>);

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ ok: true, orgId: "org-1" }) })));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); assign.mockClear(); });

describe("accepting an invitation (no emails, no code field)", () => {
  it("logged out: creates the account with email + password on the server and lands inside the organization", async () => {
    mount();
    fireEvent.change(screen.getByLabelText("Correo"), { target: { value: "ana@x.test" } });
    fireEvent.change(screen.getByLabelText("Contraseña"), { target: { value: "supersecret" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Crear cuenta y unirme" })); });
    expect(calls()[0][0]).toBe("/api/invites/accept");
    expect(JSON.parse(calls()[0][1].body as string)).toEqual({ input: "ABCD2345", mode: "signup", email: "ana@x.test", password: "supersecret" });
    expect(assign).toHaveBeenCalledWith("/orgs/org-1");
    expect(screen.queryByLabelText(/código/i)).toBeNull(); // never asks for an email code
  });
  it("can switch to sign in", async () => {
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Iniciar sesión" }));
    fireEvent.change(screen.getByLabelText("Correo"), { target: { value: "ana@x.test" } });
    fireEvent.change(screen.getByLabelText("Contraseña"), { target: { value: "supersecret" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Entrar y unirme" })); });
    expect(JSON.parse(calls()[0][1].body as string)).toMatchObject({ mode: "signin" });
  });
  it("signed in: one button, no form", async () => {
    mount({ signedInAs: "ana@x.test" });
    expect(screen.queryByLabelText("Contraseña")).toBeNull();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Unirme a la organización" })); });
    expect(JSON.parse(calls()[0][1].body as string)).toEqual({ input: "ABCD2345", mode: "session" });
    expect(assign).toHaveBeenCalledWith("/orgs/org-1");
  });
  it("shows the server's message and stays on the page when it fails", async () => {
    (fetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ ok: false, json: async () => ({ error: "There is already an account with that email. Sign in instead." }) });
    mount();
    fireEvent.change(screen.getByLabelText("Correo"), { target: { value: "ana@x.test" } });
    fireEvent.change(screen.getByLabelText("Contraseña"), { target: { value: "supersecret" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Crear cuenta y unirme" })); });
    expect(screen.getByRole("alert").textContent).toContain("Ya existe una cuenta");
    expect(assign).not.toHaveBeenCalled();
  });
  it("tells the person which address an email-locked invitation is for (masked)", () => {
    mount({ maskedEmail: "a***@x.test" });
    expect(screen.getByText(/a\*\*\*@x\.test/)).toBeTruthy();
  });
});
