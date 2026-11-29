import { describe, expect, it } from "vitest";
import { canClaimInvites, inviteSchema, signedInByEmailLink } from "./invites";

describe("inviteSchema", () => {
  it("lower-cases and trims the email; roles are solicitante or lector only", () => {
    expect(inviteSchema.parse({ email: "  Person@Community.ORG ", role: "lector" })).toEqual({ email: "person@community.org", role: "lector" });
    expect(inviteSchema.safeParse({ email: "a@b.co", role: "admin" }).success).toBe(false);
    expect(inviteSchema.safeParse({ email: "a@b.co", role: "solicitante", extra: 1 }).success).toBe(true); // extra keys are dropped
    expect(inviteSchema.parse({ email: "a@b.co", role: "solicitante", extra: 1 })).toEqual({ email: "a@b.co", role: "solicitante" });
    for (const bad of ["", "no-at", "a@b", "a b@c.co", "x".repeat(250) + "@b.co"]) expect(inviteSchema.safeParse({ email: bad, role: "lector" }).success, bad).toBe(false);
  });
});

describe("who may claim an invitation", () => {
  const otp = [{ method: "otp", timestamp: 1 }], magic = [{ method: "magiclink", timestamp: 1 }], password = [{ method: "password", timestamp: 1 }];
  it("only a session that came from an email link (otp or magiclink)", () => {
    expect(signedInByEmailLink(otp)).toBe(true);
    expect(signedInByEmailLink(magic)).toBe(true);
    expect(signedInByEmailLink(password)).toBe(false);
    expect(signedInByEmailLink([...password, ...otp])).toBe(true);
    for (const bad of [undefined, null, [], "otp", {}, [{}], [null], [{ method: "oauth" }]]) expect(signedInByEmailLink(bad), JSON.stringify(bad)).toBe(false);
  });
  it("a confirmed email alone is not enough (Confirm email is off: it is set at sign-up)", () => {
    expect(canClaimInvites({ emailConfirmedAt: "2026-01-01", amr: password })).toBe(false);
    expect(canClaimInvites({ emailConfirmedAt: "2026-01-01", amr: otp })).toBe(true);
    expect(canClaimInvites({ emailConfirmedAt: null, amr: otp })).toBe(false);
  });
});
