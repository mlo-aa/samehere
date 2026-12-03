// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Activation } from "@/app/orgs/new/createOrgFlow";
import { I18nProvider } from "@/i18n/client";
import PollarActivate from "./PollarActivate";

afterEach(cleanup);
const show = (activation: Activation, extra: Partial<React.ComponentProps<typeof PollarActivate>> = {}, locale: "en" | "es" = "en") => {
  const onActivate = vi.fn(); const onRetryConfig = vi.fn();
  render(<I18nProvider locale={locale}><PollarActivate activation={activation} onActivate={onActivate} onRetryConfig={onRetryConfig} idleLabel="Sign in" {...extra} /></I18nProvider>);
  return { onActivate, onRetryConfig };
};

describe("PollarActivate (shared by every screen that needs a Stellar account)", () => {
  it("loading: disabled, busy, with a spinner; a click does nothing", () => {
    const { onActivate } = show("loading");
    const b = screen.getByRole("button") as HTMLButtonElement;
    expect(b.disabled).toBe(true); expect(b.getAttribute("aria-busy")).toBe("true");
    fireEvent.click(b); expect(onActivate).not.toHaveBeenCalled();
  });
  it("creating: a status with Pollar's reason, and no button", () => {
    show("creating", { reason: "Your Stellar account is being prepared." });
    expect(screen.getByRole("status").textContent).toContain("Creating your account…");
    expect(screen.getByRole("status").textContent).toContain("Your Stellar account is being prepared.");
    expect(screen.queryByRole("button")).toBeNull();
  });
  it("timeout: says it is taking long, shows the reason and offers a retry that activates again", () => {
    const { onActivate } = show("timeout", { reason: "Waiting for the first funding." });
    expect(screen.getByRole("alert").textContent).toContain("Your account is taking longer than expected. Try again.");
    expect(screen.getByRole("alert").textContent).toContain("Waiting for the first funding.");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onActivate).toHaveBeenCalledTimes(1);
  });
  it("failed: the short error plus Pollar's reason and a retry", () => {
    const { onActivate } = show("failed", { reason: "Your Stellar account could not be created." });
    expect(screen.getByRole("alert").textContent).toContain("We could not set up your Stellar account. Try again.");
    expect(screen.getByRole("alert").textContent).toContain("Your Stellar account could not be created.");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onActivate).toHaveBeenCalledTimes(1);
  });
  it("config_error: a retry that calls retryConfig, not the sign-in", () => {
    const { onActivate, onRetryConfig } = show("config_error");
    expect(screen.getByRole("alert").textContent).toBe("We could not load the sign-in service. Try again.");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetryConfig).toHaveBeenCalledTimes(1); expect(onActivate).not.toHaveBeenCalled();
  });
  it("unavailable: only points to Solana where there is an Advanced options", () => {
    show("unavailable");
    expect(screen.getByRole("alert").textContent).toBe("Stellar accounts are not available in this app yet.");
    cleanup();
    show("unavailable", { pointToSolana: true });
    expect(screen.getByRole("alert").textContent).toContain("Choose Solana in Advanced options.");
  });
  it("idle: the label, and the click activates", () => {
    const { onActivate } = show("idle");
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(onActivate).toHaveBeenCalledTimes(1);
  });
  it("the retry speaks voseo in Spanish", () => {
    show("failed", {}, "es");
    expect(screen.getByRole("button").textContent).toBe("Probá de nuevo");
    cleanup();
    show("timeout", {}, "es");
    expect(screen.getByRole("alert").textContent).toBe("Tu cuenta está tardando más de lo esperado. Probá de nuevo.");
    cleanup();
    show("config_error", {}, "es");
    expect(screen.getByRole("alert").textContent).toBe("No pudimos cargar el servicio de acceso. Probá de nuevo.");
  });
});
