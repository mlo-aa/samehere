import { describe, expect, it } from "vitest";
import { appInviteLink, CODE_ALPHABET, CODE_LENGTH, INVITE_TTL_MS, inviteExpiry, isCode, isToken, mintAppInvite, normalizeCode, parseInviteInput, prettyCode, sha256 } from "./appInvite";

describe("app invitations", () => {
  it("a token is an 8-character code followed by a random secret; only hashes are derived", () => {
    const a = mintAppInvite(), b = mintAppInvite();
    expect(a.code).toHaveLength(CODE_LENGTH);
    expect([...a.code].every((c) => CODE_ALPHABET.includes(c))).toBe(true);
    expect(a.token.startsWith(a.code)).toBe(true);
    expect(isToken(a.token)).toBe(true);
    expect(a.token).not.toBe(b.token);
    expect(a.codeHash).toBe(sha256(a.code));
    expect(a.tokenHash).toBe(sha256(a.token));
    expect(a.tokenHash).not.toContain(a.token);
  });
  it("the alphabet leaves out look-alikes (0 O 1 I L)", () => { for (const c of "01OIL") expect(CODE_ALPHABET).not.toContain(c); });
  it("people type codes sloppily: case, spaces and dashes are forgiven", () => {
    expect(normalizeCode(" ab3d-k7mp ")).toBe("AB3DK7MP");
    expect(parseInviteInput("ab3d-k7mp")).toEqual({ kind: "code", code: "AB3DK7MP" });
    expect(prettyCode("AB3DK7MP")).toBe("AB3D-K7MP");
  });
  it("parses a whole token as a token and rejects junk", () => {
    const { token, code } = mintAppInvite();
    expect(parseInviteInput(token)).toEqual({ kind: "token", code, token });
    for (const bad of ["", "short", "ABCDEFG0", "x".repeat(40), "AB3DK7MP!"]) expect(parseInviteInput(bad), bad).toBeNull();
    expect(isCode("AB3DK7MP")).toBe(true);
  });
  it("the link is built on the base URL it is given, with no double slash", () => {
    expect(appInviteLink("https://x.example/", "TOKEN")).toBe("https://x.example/invite/TOKEN");
  });
  it("invitations last 7 days", () => {
    expect(INVITE_TTL_MS).toBe(7 * 86400000);
    expect(new Date(inviteExpiry(0)).getTime()).toBe(INVITE_TTL_MS);
  });
});
