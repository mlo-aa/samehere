import { describe, expect, it } from "vitest";
import { forgetPollarSession, pollarEmailMismatch } from "./pollarSession";

function store(entries: Record<string, string>) {
  const m = new Map(Object.entries(entries));
  return { get length() { return m.size; }, key: (i: number) => [...m.keys()][i] ?? null, removeItem: (k: string) => { m.delete(k); }, keys: () => [...m.keys()] };
}

describe("forgetPollarSession", () => {
  it("removes the session and the DPoP nonce of any app id, and nothing else", () => {
    const s = store({ "pollar:pub_testnet_abc:session": "{}", "pollar:pub_testnet_abc:dpopNonce": "n", "pollar:other:session": "{}", "sb-auth-token": "x", "pollar:pub_testnet_abc:theme": "dark" });
    expect(forgetPollarSession(s).sort()).toEqual(["pollar:other:session", "pollar:pub_testnet_abc:dpopNonce", "pollar:pub_testnet_abc:session"]);
    expect(s.keys().sort()).toEqual(["pollar:pub_testnet_abc:theme", "sb-auth-token"]);
  });
  it("does nothing without storage and never throws when storage is blocked", () => {
    expect(forgetPollarSession(null)).toEqual([]);
    const blocked = { get length(): number { throw new Error("denied"); }, key: () => null, removeItem: () => undefined };
    expect(forgetPollarSession(blocked)).toEqual([]);
  });
});

describe("pollarEmailMismatch", () => {
  it("is true only when both emails are known and differ (case and spaces ignored)", () => {
    expect(pollarEmailMismatch("a@x.com", "b@x.com")).toBe(true);
    expect(pollarEmailMismatch("A@x.com ", "a@X.com")).toBe(false);
    expect(pollarEmailMismatch(null, "b@x.com")).toBe(false);
    expect(pollarEmailMismatch("a@x.com", null)).toBe(false);
    expect(pollarEmailMismatch("a@x.com", undefined)).toBe(false);
  });
});
