import { describe, expect, it } from "vitest";
import { friendlyAuthError, safeNext, validateCredentials } from "./authForm";

describe("login form helpers", () => {
  it("password minimum is 8 and the email must look like one", () => {
    expect(validateCredentials("a@b.co", "1234567")).toMatch(/at least 8/);
    expect(validateCredentials("a@b.co", "12345678")).toBeNull();
    expect(validateCredentials("nope", "12345678")).toMatch(/valid email/);
    expect(validateCredentials(" a@b.co ", "12345678")).toBeNull();
  });
  it("next stays on this site", () => {
    expect(safeNext("/orgs/1")).toBe("/orgs/1");
    for (const bad of ["//evil.com", "https://evil.com", "evil", null, ""]) expect(safeNext(bad)).toBe("/");
  });
  it("auth errors become friendly messages and never echo the raw text", () => {
    expect(friendlyAuthError("Invalid login credentials")).toMatch(/Wrong email or password/);
    expect(friendlyAuthError("User already registered")).toMatch(/already has an account/);
    expect(friendlyAuthError("email rate limit exceeded", "over_email_send_rate_limit")).toMatch(/Too many attempts/);
    expect(friendlyAuthError("boom internal stack")).toBe("Something went wrong. Try again in a moment.");
  });
});
