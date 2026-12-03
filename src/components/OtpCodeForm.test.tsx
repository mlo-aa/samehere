// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/i18n/client";
import OtpCodeForm from "./OtpCodeForm";

const mount = (props: Partial<React.ComponentProps<typeof OtpCodeForm>> = {}, locale: "en" | "es" = "en") => {
  const onVerify = vi.fn(async () => null as { message?: string; code?: string } | null);
  const onResend = vi.fn(async () => null as { message?: string } | null);
  render(<I18nProvider locale={locale}><OtpCodeForm email="a@b.org" onVerify={onVerify} onResend={onResend} {...props} /></I18nProvider>);
  return { onVerify, onResend };
};
const type = (v: string) => fireEvent.change(screen.getByLabelText("6-digit code"), { target: { value: v } });
const verifyBtn = () => screen.getByRole("button", { name: "Verify code" }) as HTMLButtonElement;

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("email code form", () => {
  it("shows the address locked and enables Verify only with 6 digits (pasted spaces are dropped)", () => {
    mount();
    expect((screen.getByLabelText("Email") as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByLabelText("Email") as HTMLInputElement).value).toBe("a@b.org");
    expect(verifyBtn().disabled).toBe(true);
    type("123 456");
    expect((screen.getByLabelText("6-digit code") as HTMLInputElement).value).toBe("123456");
    expect(verifyBtn().disabled).toBe(false);
  });
  it("sends the code to onVerify", async () => {
    const { onVerify } = mount();
    type("123456");
    await act(async () => { fireEvent.click(verifyBtn()); });
    expect(onVerify).toHaveBeenCalledWith("123456");
  });
  it("shows a clear message for a wrong code and for a rate limit", async () => {
    const { onVerify } = mount();
    onVerify.mockResolvedValueOnce({ message: "Token has expired or is invalid", code: "otp_expired" });
    type("111111");
    await act(async () => { fireEvent.click(verifyBtn()); });
    expect(screen.getByRole("alert").textContent).toBe("That code is not right. Check it and try again, or request a new one.");
    onVerify.mockResolvedValueOnce({ message: "rate limit", code: "over_request_rate_limit" });
    await act(async () => { fireEvent.click(verifyBtn()); });
    expect(screen.getByRole("alert").textContent).toContain("Too many attempts");
  });
  it("says the code expired once its lifetime passed", async () => {
    const { onVerify } = mount();
    await act(async () => { vi.advanceTimersByTime(3_600_001); });
    onVerify.mockResolvedValueOnce({ message: "Token has expired or is invalid", code: "otp_expired" });
    type("111111");
    await act(async () => { fireEvent.click(verifyBtn()); });
    expect(screen.getByRole("alert").textContent).toBe("The code expired. Request a new one.");
  });
  it("resend waits 60 seconds, counts down, then resends and starts the cooldown again", async () => {
    const { onResend } = mount();
    const resend = () => screen.getByRole("button", { name: /^Resend code/ }) as HTMLButtonElement;
    expect(resend().textContent).toBe("Resend code in 60s");
    expect(resend().disabled).toBe(true);
    await act(async () => { vi.advanceTimersByTime(30_000); });
    expect(resend().textContent).toBe("Resend code in 30s");
    await act(async () => { vi.advanceTimersByTime(30_000); });
    expect(resend().textContent).toBe("Resend code");
    expect(resend().disabled).toBe(false);
    await act(async () => { fireEvent.click(resend()); });
    expect(onResend).toHaveBeenCalledTimes(1);
    expect(screen.getByText("A new code was sent. Check your inbox.")).toBeTruthy();
    expect(resend().textContent).toBe("Resend code in 60s");
  });
  it("shows a resend failure and does not restart the cooldown", async () => {
    const { onResend } = mount();
    onResend.mockResolvedValueOnce({ message: "No account." });
    await act(async () => { vi.advanceTimersByTime(60_000); });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Resend code" })); });
    expect(screen.getByRole("alert").textContent).toBe("No account.");
    expect((screen.getByRole("button", { name: "Resend code" }) as HTMLButtonElement).disabled).toBe(false);
  });
  it("speaks Spanish", () => {
    mount({}, "es");
    expect(screen.getByRole("button", { name: "Verificar código" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Reenviar código en 60 s" })).toBeTruthy();
  });
});
