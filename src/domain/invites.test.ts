import { describe, expect, it } from "vitest";
import { inviteSchema } from "./invites";

describe("inviteSchema", () => {
  it("lower-cases and trims the email; roles are solicitante or lector only", () => {
    expect(inviteSchema.parse({ email: "  Person@Community.ORG ", role: "lector" })).toEqual({ email: "person@community.org", role: "lector" });
    expect(inviteSchema.safeParse({ email: "a@b.co", role: "admin" }).success).toBe(false);
    expect(inviteSchema.safeParse({ email: "a@b.co", role: "solicitante", extra: 1 }).success).toBe(true); // extra keys are dropped
    expect(inviteSchema.parse({ email: "a@b.co", role: "solicitante", extra: 1 })).toEqual({ email: "a@b.co", role: "solicitante" });
    for (const bad of ["", "no-at", "a@b", "a b@c.co", "x".repeat(250) + "@b.co"]) expect(inviteSchema.safeParse({ email: bad, role: "lector" }).success, bad).toBe(false);
  });
});
