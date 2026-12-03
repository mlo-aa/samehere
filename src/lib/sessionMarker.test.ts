import { describe, expect, it } from "vitest";
import { signedInByEmailLink } from "@/domain/invites";
import { sessionIdOf, trustedAmr } from "./sessionMarker";

const jwt = (payload: object) => `h.${Buffer.from(JSON.stringify(payload)).toString("base64url")}.s`;
const claims = { amr: [{ method: "otp" }], session_id: "S1" };
const marked = (ids: string[]) => async (id: string) => ids.includes(id);

describe("a passkey session never counts as an email-link session", () => {
  it("a session the server did not create from a passkey keeps its amr (magic links still claim invitations)", async () => {
    expect(signedInByEmailLink(await trustedAmr(claims, marked([])))).toBe(true);
    expect(signedInByEmailLink(await trustedAmr(claims, marked(["OTHER"])))).toBe(true); // another session being marked changes nothing
  });
  it("a passkey session is never an email-link session, with NO cookie anywhere: the server's own record decides", async () => {
    expect(signedInByEmailLink(await trustedAmr(claims, marked(["S1"])))).toBe(false);
  });
  it("fails closed: if the record cannot be read, or the token has no session id, the otp label is not trusted", async () => {
    expect(signedInByEmailLink(await trustedAmr(claims, async () => { throw new Error("db down"); }))).toBe(false);
    expect(signedInByEmailLink(await trustedAmr({ amr: [{ method: "otp" }] }, marked([])))).toBe(false);
  });
  it("handles missing claims and reads the session id out of an access token", async () => {
    expect(await trustedAmr(null, marked(["S1"]))).toBeUndefined();
    expect(sessionIdOf(jwt({ session_id: "abc" }))).toBe("abc");
    expect(sessionIdOf("garbage")).toBeNull();
    expect(sessionIdOf(jwt({}))).toBeNull();
  });
});
