// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/i18n/client";

const auth = { getSession: vi.fn(), updateUser: vi.fn() };
vi.mock("@/lib/supabase/client", () => ({ createSupabaseBrowser: () => ({ auth }) }));
vi.mock("next/link", () => ({ default: ({ href, children, ...r }: { href: string; children: React.ReactNode }) => <a href={href} {...r}>{children}</a> }));
const { default: ResetForm } = await import("./ResetForm");

const mount = () => render(<I18nProvider locale="en"><ResetForm /></I18nProvider>);
beforeEach(() => { vi.clearAllMocks(); auth.getSession.mockResolvedValue({ data: { session: { user: {} } } }); auth.updateUser.mockResolvedValue({ error: null }); });
afterEach(() => cleanup());

describe("/reset", () => {
  it("sends the person to ask for a new link when there is no session", async () => {
    auth.getSession.mockResolvedValue({ data: { session: null } });
    mount();
    expect((await screen.findByRole("alert")).textContent).toMatch(/link expired/);
    expect(screen.getByRole("link", { name: "Back to sign in" }).getAttribute("href")).toBe("/login");
  });
  it("checks both passwords before calling Supabase", async () => {
    mount();
    const pw = await screen.findByLabelText("New password");
    fireEvent.change(pw, { target: { value: "longenough1" } });
    fireEvent.change(screen.getByLabelText("Repeat the new password"), { target: { value: "different11" } });
    await act(async () => { fireEvent.submit(pw.closest("form")!); });
    expect(auth.updateUser).not.toHaveBeenCalled();
    expect((await screen.findByRole("alert")).textContent).toBe("The two passwords are not the same.");
  });
  it("saves the new password", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mount();
    const pw = await screen.findByLabelText("New password");
    fireEvent.change(pw, { target: { value: "longenough1" } });
    fireEvent.change(screen.getByLabelText("Repeat the new password"), { target: { value: "longenough1" } });
    await act(async () => { fireEvent.submit(pw.closest("form")!); });
    expect(auth.updateUser).toHaveBeenCalledWith({ password: "longenough1" });
    expect((await screen.findByRole("status")).textContent).toMatch(/password was changed/);
    vi.useRealTimers();
  });
  it("explains a reused password in plain words", async () => {
    auth.updateUser.mockResolvedValue({ error: { message: "New password should be different from the old password.", code: "same_password" } });
    mount();
    const pw = await screen.findByLabelText("New password");
    fireEvent.change(pw, { target: { value: "longenough1" } });
    fireEvent.change(screen.getByLabelText("Repeat the new password"), { target: { value: "longenough1" } });
    await act(async () => { fireEvent.submit(pw.closest("form")!); });
    expect((await screen.findByRole("alert")).textContent).toBe("Choose a password you have not used before.");
  });
});
