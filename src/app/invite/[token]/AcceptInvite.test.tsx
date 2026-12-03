// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/i18n/client";

const assign = vi.fn();
const { default: AcceptInvite } = await import("./AcceptInvite");
const calls = () => (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls as [string, RequestInit][];
const mount = () => render(<I18nProvider locale="en"><AcceptInvite token="tok" maskedEmail="a***@org.test" /></I18nProvider>);

beforeEach(() => {
  Object.defineProperty(window, "location", { value: { ...window.location, assign, origin: "http://localhost" }, writable: true });
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ ok: true }) })));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); assign.mockClear(); });

async function toCodeStep() {
  mount();
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Email me a code" })); });
}

describe("invitation with an email code", () => {
  it("emails the code, then shows the code field with the invited address locked (and masked)", async () => {
    await toCodeStep();
    expect(calls()[0][0]).toBe("/api/invite-link/send");
    const email = screen.getByLabelText("Email") as HTMLInputElement;
    expect(email.value).toBe("a***@org.test");
    expect(email.disabled).toBe(true);
    expect(screen.getByLabelText("6-digit code")).toBeTruthy();
  });
  it("verifies on the server (the page never has the full address) and continues through /auth/claim", async () => {
    await toCodeStep();
    fireEvent.change(screen.getByLabelText("6-digit code"), { target: { value: "654321" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Verify code" })); });
    expect(calls()[1][0]).toBe("/api/invite-link/verify");
    expect(JSON.parse(calls()[1][1].body as string)).toEqual({ token: "tok", code: "654321" });
    expect(assign).toHaveBeenCalledWith("http://localhost/auth/claim?next=%2Fapp");
  });
  it("a wrong code stays on the page with a clear message", async () => {
    await toCodeStep();
    (fetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ ok: false, json: async () => ({ error: "Token has expired or is invalid", code: "otp_expired" }) });
    fireEvent.change(screen.getByLabelText("6-digit code"), { target: { value: "111111" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Verify code" })); });
    expect(screen.getByRole("alert").textContent).toContain("not right");
    expect(assign).not.toHaveBeenCalled();
  });
  it("shows the server's message when sending fails", async () => {
    (fetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ ok: false, json: async () => ({ error: "Too many attempts. Try again later." }) });
    mount();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Email me a code" })); });
    expect(screen.getByRole("alert").textContent).toBe("Too many attempts. Try again later.");
  });
});
