// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/i18n/client";

const auth = { signInWithPassword: vi.fn(), signUp: vi.fn(), resetPasswordForEmail: vi.fn() };
const passkeySupported = vi.hoisted(() => ({ on: true }));
vi.mock("@/lib/supabase/client", () => ({ createSupabaseBrowser: () => ({ auth }) }));
vi.mock("@/lib/supabase/env", () => ({ getSupabaseEnv: () => ({ url: "https://x.supabase.co", anonKey: "k" }) }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(window.location.search) }));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("@/components/PasskeyButtons", () => ({ PasskeyLoginButton: () => (passkeySupported.on ? <button>Sign in with passkey</button> : null) }));
const assign = vi.fn();
const { default: LoginPage } = await import("./page");

const mount = (search = "", locale: "en" | "es" = "en") => {
  window.history.replaceState({}, "", `/login${search}`);
  Object.defineProperty(window, "location", { value: { ...window.location, assign, origin: "http://localhost", search }, writable: true });
  return render(<I18nProvider locale={locale}><LoginPage /></I18nProvider>);
};
const typeEmail = (v: string) => fireEvent.change(screen.getByLabelText(/^(Email|Correo)/), { target: { value: v } });
const typePassword = (v: string) => fireEvent.change(screen.getByLabelText(/^(Password|Contraseña)/), { target: { value: v } });

beforeEach(() => {
  vi.clearAllMocks(); passkeySupported.on = true; window.sessionStorage.clear();
  auth.signInWithPassword.mockResolvedValue({ error: null }); auth.signUp.mockResolvedValue({ data: { session: null }, error: null }); auth.resetPasswordForEmail.mockResolvedValue({ error: null });
});
afterEach(() => cleanup());

describe("login: only two ways in", () => {
  it("offers the passkey first and the password as the backup, and nothing else (no code, no Google, no wallet)", () => {
    mount();
    expect(screen.getByRole("button", { name: "Sign in with passkey" })).toBeTruthy();
    expect(screen.getByLabelText("Password")).toBeTruthy();
    expect(screen.queryByText(/code/i)).toBeNull();
    expect(screen.queryByText(/google|wallet|phantom/i)).toBeNull();
  });
  it("hides the passkey button when the browser cannot do passkeys", () => {
    passkeySupported.on = false;
    mount();
    expect(screen.queryByRole("button", { name: "Sign in with passkey" })).toBeNull();
    expect(screen.getByLabelText("Password")).toBeTruthy();
  });
  it("signs in with the password, marks the one-time passkey offer and goes to the next page", async () => {
    mount("?next=%2Forgs%2F1");
    typeEmail("ana@org.test"); typePassword("correct horse");
    await act(async () => { fireEvent.submit(screen.getByLabelText("Password").closest("form")!); });
    expect(auth.signInWithPassword).toHaveBeenCalledWith({ email: "ana@org.test", password: "correct horse" });
    expect(window.sessionStorage.getItem("samehere:passkey-offer-pending")).toBe("1");
    expect(assign).toHaveBeenCalledWith("/orgs/1");
  });
  it("says it in plain Spanish when the password is wrong, never the raw error", async () => {
    auth.signInWithPassword.mockResolvedValue({ error: { message: "Invalid login credentials", code: "invalid_credentials" } });
    mount("", "es");
    typeEmail("ana@org.test"); typePassword("incorrecta1");
    await act(async () => { fireEvent.submit(screen.getByLabelText("Contraseña").closest("form")!); });
    expect((await screen.findByRole("alert")).textContent).toBe("Correo o contraseña incorrectos.");
    expect(assign).not.toHaveBeenCalled();
  });
  it("turns an unknown failure into a calm sentence", async () => {
    auth.signInWithPassword.mockRejectedValue(new Error("TypeError: Failed to fetch at https://x.supabase.co/auth/v1/token"));
    mount();
    typeEmail("ana@org.test"); typePassword("whatever123");
    await act(async () => { fireEvent.submit(screen.getByLabelText("Password").closest("form")!); });
    expect((await screen.findByRole("alert")).textContent).toBe("Something went wrong. Try again in a moment.");
  });
});

describe("I forgot my password", () => {
  it("asks Supabase for a reset email that lands on /reset, and answers the same for any address", async () => {
    mount();
    fireEvent.click(screen.getByRole("button", { name: "I forgot my password" }));
    typeEmail("ana@org.test");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Send the link" })); });
    expect(auth.resetPasswordForEmail).toHaveBeenCalledWith("ana@org.test", { redirectTo: "http://localhost/auth/callback?next=%2Freset" });
    expect((await screen.findByRole("status")).textContent).toMatch(/If that email has an account/);
  });
  it("rejects an address that is not an email without asking Supabase", async () => {
    mount();
    fireEvent.click(screen.getByRole("button", { name: "I forgot my password" }));
    typeEmail("nope");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Send the link" })); });
    expect(auth.resetPasswordForEmail).not.toHaveBeenCalled();
    expect((await screen.findByRole("alert")).textContent).toBe("Enter a valid email address.");
  });
});
