// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/i18n/client";

const auth = { signInWithOtp: vi.fn(), verifyOtp: vi.fn(), signInWithPassword: vi.fn(), signUp: vi.fn() };
vi.mock("@/lib/supabase/client", () => ({ createSupabaseBrowser: () => ({ auth }) }));
vi.mock("@/lib/supabase/env", () => ({ getSupabaseEnv: () => ({ url: "https://x.supabase.co", anonKey: "k" }) }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(window.location.search) }));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("@/components/PasskeyButtons", () => ({ PasskeyLoginButton: () => null }));
vi.mock("@/components/ui/Toaster", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn() }) }));
const assign = vi.fn();
const { default: LoginPage } = await import("./page");

const mount = (search = "", locale: "en" | "es" = "en") => {
  window.history.replaceState({}, "", `/login${search}`);
  Object.defineProperty(window, "location", { value: { ...window.location, assign, origin: "http://localhost", search }, writable: true });
  return render(<I18nProvider locale={locale}><LoginPage /></I18nProvider>);
};
const typeEmail = (v: string) => fireEvent.change(screen.getByLabelText("Email"), { target: { value: v } });

beforeEach(() => { vi.clearAllMocks(); auth.signInWithOtp.mockResolvedValue({ error: null }); auth.verifyOtp.mockResolvedValue({ error: null }); });
afterEach(() => cleanup());

async function getToCodeStep(search = "") {
  mount(search);
  fireEvent.click(screen.getByRole("button", { name: "Prefer no password? Email me a code" }));
  typeEmail("ana@org.test");
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Get a code" })); });
}

describe("login with an email code", () => {
  it("requests the code without creating accounts, keeping the link as an alternative in the same email", async () => {
    await getToCodeStep("?next=%2Forgs%2F1");
    const [args] = auth.signInWithOtp.mock.calls[0];
    expect(args.email).toBe("ana@org.test");
    expect(args.options.shouldCreateUser).toBe(false);
    expect(args.options.emailRedirectTo).toBe("http://localhost/auth/callback?next=%2Forgs%2F1");
    expect(screen.getByLabelText("6-digit code")).toBeTruthy();
    expect(screen.getByText(/open the link in the same email/)).toBeTruthy();
  });
  it("verifies with verifyOtp(type email) and continues through /auth/claim to next", async () => {
    await getToCodeStep("?next=%2Forgs%2F1");
    fireEvent.change(screen.getByLabelText("6-digit code"), { target: { value: "123456" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Verify code" })); });
    expect(auth.verifyOtp).toHaveBeenCalledWith({ email: "ana@org.test", token: "123456", type: "email" });
    expect(assign).toHaveBeenCalledWith("http://localhost/auth/claim?next=%2Forgs%2F1");
  });
  it("a wrong code shows a clear error and does not navigate", async () => {
    auth.verifyOtp.mockResolvedValue({ error: { message: "Token has expired or is invalid", code: "otp_expired" } });
    await getToCodeStep();
    fireEvent.change(screen.getByLabelText("6-digit code"), { target: { value: "000000" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Verify code" })); });
    expect(screen.getByRole("alert").textContent).toContain("not right");
    expect(assign).not.toHaveBeenCalled();
  });
  it("someone without an account is told to create one", async () => {
    auth.signInWithOtp.mockResolvedValue({ error: { message: "Signups not allowed for otp", code: "otp_disabled" } });
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Prefer no password? Email me a code" }));
    typeEmail("nobody@org.test");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Get a code" })); });
    expect(screen.getByRole("alert").textContent).toBe("We did not find an account with that email. Create one first.");
  });
  it("resend asks Supabase again (after the 60 s cooldown) and the typed email can no longer change", async () => {
    vi.useFakeTimers();
    try {
      await getToCodeStep();
      expect((screen.getAllByLabelText("Email")[0] as HTMLInputElement).readOnly).toBe(true);
      await act(async () => { vi.advanceTimersByTime(60_000); });
      await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Resend code" })); });
      expect(auth.signInWithOtp).toHaveBeenCalledTimes(2);
    } finally { vi.useRealTimers(); }
  });
  it("speaks Spanish", () => {
    mount("", "es");
    expect(screen.getByRole("button", { name: "¿Preferís no usar contraseña? Recibir código" })).toBeTruthy();
  });
});
