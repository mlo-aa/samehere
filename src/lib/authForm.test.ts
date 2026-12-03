import { describe, expect, it } from "vitest";
import { claimUrl, cleanCode, friendlyAuthError, otpSendError, otpVerifyError, OTP_TTL_MS, safeNext, validateCode, validateCredentials } from "./authForm";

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
  it("rejects backslash tricks and anything that leaves the origin", () => {
    expect(safeNext("/\\evil.com")).toBe("/");        // the string /\evil.com
    expect(safeNext("/\\\\evil.com")).toBe("/");     // the string /\\evil.com
    expect(safeNext("/ok\\path")).toBe("/");
    expect(safeNext("/\t/evil.com")).toBe("/");
    expect(safeNext("/%2f/evil.com", "https://app.test")).toBe("/%2f/evil.com"); // still a path on our own origin
    expect(safeNext("/orgs/1?x=1#h", "https://app.test")).toBe("/orgs/1?x=1#h");
  });
  it("auth errors become friendly messages and never echo the raw text", () => {
    expect(friendlyAuthError("Invalid login credentials")).toMatch(/Wrong email or password/);
    expect(friendlyAuthError("User already registered")).toMatch(/already has an account/);
    expect(friendlyAuthError("email rate limit exceeded", "over_email_send_rate_limit")).toMatch(/Too many attempts/);
    expect(friendlyAuthError("boom internal stack")).toBe("Something went wrong. Try again in a moment.");
  });
});


describe("email code helpers", () => {
  it("keeps only up to 6 digits, even when pasted with spaces or dashes", () => {
    expect(cleanCode("123 456")).toBe("123456");
    expect(cleanCode("12-34-56-78")).toBe("123456");
    expect(cleanCode("abc")).toBe("");
  });
  it("asks for the 6 digits", () => {
    expect(validateCode("12345")).toBe("Enter the 6-digit code.");
    expect(validateCode("123456")).toBeNull();
  });
  it("says wrong when it was just sent, expired after its lifetime, and rate-limited on too many tries", () => {
    const e = "Token has expired or is invalid";
    expect(otpVerifyError(e, "otp_expired", 30_000)).toBe("That code is not right. Check it and try again, or request a new one.");
    expect(otpVerifyError(e, "otp_expired", OTP_TTL_MS + 1)).toBe("The code expired. Request a new one.");
    expect(otpVerifyError("email rate limit exceeded", "over_email_send_rate_limit", 0)).toBe("Too many attempts. Wait a few minutes and try again.");
    expect(otpVerifyError("boom", undefined, 0)).toBe("Something went wrong. Try again in a moment.");
  });
  it("tells a person without an account to create one first", () => {
    expect(otpSendError("Signups not allowed for otp", "otp_disabled")).toBe("We did not find an account with that email. Create one first.");
    expect(otpSendError("x", "over_email_send_rate_limit")).toBe("Too many attempts. Wait a few minutes and try again.");
  });
  it("builds the claim URL with an encoded next", () => {
    expect(claimUrl("https://s.app", "/invite/abc?x=1")).toBe("https://s.app/auth/claim?next=%2Finvite%2Fabc%3Fx%3D1");
  });
});
