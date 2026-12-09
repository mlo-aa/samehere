import { describe, expect, it } from "vitest";
import type { LoginMethod } from "./loginMethod";
import { WRONG_METHOD_TEXT, configuredLoginMethod, isLoginMethod, loginMethodVerdict, sessionMethod } from "./loginMethod";

describe("configuredLoginMethod", () => {
  it("defaults to the email code, and accepts a known method from the env", () => {
    expect(configuredLoginMethod(undefined)).toBe("email");
    expect(configuredLoginMethod("")).toBe("email");
    expect(configuredLoginMethod("nonsense")).toBe("email");
    expect(configuredLoginMethod(" Google ")).toBe("google");
  });
});

describe("sessionMethod", () => {
  it("reads the method from the Pollar wallet provider, and is null for anything else (passkey, external wallets, unknown)", () => {
    expect(sessionMethod("google")).toBe("google");
    expect(sessionMethod("email")).toBe("email");
    for (const p of ["passkey", "freighter", null, undefined, 3]) expect(sessionMethod(p)).toBeNull();
    expect(isLoginMethod("github")).toBe(true);
  });
});

describe("loginMethodVerdict", () => {
  const W = "GAAA", OTHER = "GBBB";
  const v = (current: LoginMethod | null, linkedWallet: string | null, linkedMethod: LoginMethod | null, address = W) =>
    loginMethodVerdict({ current, linkedWallet, linkedMethod, address, configured: "email" });
  it("no linked wallet: only the configured method (the default applies to new users alone)", () => {
    expect(v("email", null, null)).toEqual({ ok: true, backfill: false });
    expect(v("google", null, null)).toEqual({ ok: false, use: "email" });
  });
  it("NULL method + same wallet: any method passes and the method is backfilled", () => {
    expect(v("google", W, null)).toEqual({ ok: true, backfill: true });
    expect(v("email", W, null)).toEqual({ ok: true, backfill: true });
  });
  it("NULL method + another wallet: not blocked by the default method (the server decides, wallet_is_member -> other method)", () => {
    expect(v("google", W, null, OTHER)).toEqual({ ok: true, backfill: false });
  });
  it("recorded method + same wallet: passes, nothing to backfill", () => {
    expect(v("google", W, "google")).toEqual({ ok: true, backfill: false });
  });
  it("Emilio: linked with Google, another wallet with a method that is neither -> asked to use Google", () => {
    expect(v("github", W, "google", OTHER)).toEqual({ ok: false, use: "google" });
  });
  it("recorded method + another wallet with the configured or the linked method passes", () => {
    expect(v("email", W, "google", OTHER)).toEqual({ ok: true, backfill: false });
    expect(v("google", W, "google", OTHER)).toEqual({ ok: true, backfill: false });
  });
  it("when Pollar does not say the method, nothing is enforced", () => {
    expect(v(null, W, "google", OTHER)).toEqual({ ok: true, backfill: false });
  });
  it("every message is a whole sentence that names the method", () => {
    expect(WRONG_METHOD_TEXT.email).toBe("You signed in with another method. Sign in with the email code, as the first time.");
    expect(WRONG_METHOD_TEXT.google).toContain("Google");
    expect(WRONG_METHOD_TEXT.unknown).toContain("same method");
  });
});
