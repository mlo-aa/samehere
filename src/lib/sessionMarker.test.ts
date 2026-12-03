import { describe, expect, it } from "vitest";
import { signedInByEmailLink } from "@/domain/invites";
import { sessionIdOf, trustedAmr } from "./sessionMarker";

const jwt = (payload: object) => `h.${Buffer.from(JSON.stringify(payload)).toString("base64url")}.s`;

describe("a passkey session never counts as an email-link session", () => {
  const claims = { amr: [{ method: "otp" }], session_id: "S1" };
  it("without the marker the amr is trusted as before (magic links still claim invitations)", () => {
    expect(signedInByEmailLink(trustedAmr(claims, undefined))).toBe(true);
    expect(signedInByEmailLink(trustedAmr(claims, "OTHER"))).toBe(true); // a stale marker of an older session changes nothing
  });
  it("with the marker of THIS session the otp label is replaced", () => {
    expect(signedInByEmailLink(trustedAmr(claims, "S1"))).toBe(false);
  });
  it("handles missing claims and reads the session id out of an access token", () => {
    expect(trustedAmr(null, "S1")).toBeUndefined();
    expect(sessionIdOf(jwt({ session_id: "abc" }))).toBe("abc");
    expect(sessionIdOf("garbage")).toBeNull();
    expect(sessionIdOf(jwt({}))).toBeNull();
  });
});
