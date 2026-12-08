import { describe, expect, it } from "vitest";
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
  it("the configured method always passes", () => {
    expect(loginMethodVerdict("email", null, "email")).toEqual({ ok: true });
    expect(loginMethodVerdict("email", "google", "email")).toEqual({ ok: true });
  });
  it("the method that linked the wallet passes too (people who linked before this rule keep working)", () => {
    expect(loginMethodVerdict("google", "google", "email")).toEqual({ ok: true });
  });
  it("Emilio: linked with Google, comes back with a method that is neither -> asked to use Google", () => {
    expect(loginMethodVerdict("github", "google", "email")).toEqual({ ok: false, use: "google" });
  });
  it("a first sign-in with a method that is not the configured one is asked to use the configured one", () => {
    expect(loginMethodVerdict("google", null, "email")).toEqual({ ok: false, use: "email" });
  });
  it("when Pollar does not say the method, nothing is enforced", () => {
    expect(loginMethodVerdict(null, "google", "email")).toEqual({ ok: true });
  });
  it("every message is a whole sentence that names the method", () => {
    expect(WRONG_METHOD_TEXT.email).toBe("You signed in with another method. Sign in with the email code, as the first time.");
    expect(WRONG_METHOD_TEXT.google).toContain("Google");
    expect(WRONG_METHOD_TEXT.unknown).toContain("same method");
  });
});
