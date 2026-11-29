import { describe, expect, it } from "vitest";
import { decide, movedTo, hasAuthCookie } from "./routing";

describe("proxy routing", () => {
  it("signed-out visitors get the static landing in their language, with no redirect", () => {
    expect(decide({ pathname: "/", signedIn: false, locale: "es" })).toEqual({ kind: "rewrite", to: "/l/es" });
    expect(decide({ pathname: "/", signedIn: false, locale: "en" })).toEqual({ kind: "rewrite", to: "/l/en" });
  });
  it("signed-in people never see the landing: / goes to the dashboard", () => {
    expect(decide({ pathname: "/", signedIn: true, locale: "es" })).toEqual({ kind: "redirect", to: "/app" });
  });
  it("/app and /orgs need a session; the rest of the site does not", () => {
    for (const p of ["/app", "/app/x", "/orgs", "/orgs/abc/incomes", "/orgs/new"]) expect(decide({ pathname: p, signedIn: false, locale: "en" })).toEqual({ kind: "login", next: p });
    for (const p of ["/app", "/orgs/abc"]) expect(decide({ pathname: p, signedIn: true, locale: "en" })).toEqual({ kind: "next" });
    for (const p of ["/login", "/r/abc", "/auth/callback", "/l/es", "/application"]) expect(decide({ pathname: p, signedIn: false, locale: "en" })).toEqual({ kind: "next" });
  });
  it("only a Supabase session cookie triggers the session lookup", () => {
    expect(hasAuthCookie(["sb-abc-auth-token", "samehere-lang"])).toBe(true);
    expect(hasAuthCookie(["sb-abc-auth-token.0", "sb-abc-auth-token.1"])).toBe(true);
    expect(hasAuthCookie(["samehere-lang", "_ga"])).toBe(false);
    expect(hasAuthCookie([])).toBe(false);
  });
  it("/l/<unknown language> is a 404 (rewritten to a path that does not exist); /l/en and /l/es are served", () => {
    for (const signedIn of [false, true]) {
      expect(decide({ pathname: "/l/fr", signedIn, locale: "en" })).toEqual({ kind: "rewrite", to: "/__not_found" });
      expect(decide({ pathname: "/l/xx/", signedIn, locale: "es" })).toEqual({ kind: "rewrite", to: "/__not_found" });
      expect(decide({ pathname: "/l/es", signedIn, locale: "en" })).toEqual({ kind: "next" });
      expect(decide({ pathname: "/l/en", signedIn, locale: "es" })).toEqual({ kind: "next" });
    }
  });
  it("the old /orgs/admin-invite URL is redirected to /app/admin-invite (it must not fall through to /orgs/[id])", () => {
    expect(movedTo("/orgs/admin-invite")).toBe("/app/admin-invite");
    expect(movedTo("/orgs/admin-invite/")).toBe("/app/admin-invite");
    expect(movedTo("/orgs/admin-invite-x")).toBeNull();
    expect(movedTo("/orgs/123")).toBeNull();
    expect(movedTo("/app/admin-invite")).toBeNull();
  });
  it("/docs is public for signed-out and signed-in visitors (it is not under /app or /orgs)", () => {
    for (const signedIn of [false, true]) {
      for (const pathname of ["/docs", "/docs/"]) expect(decide({ pathname, signedIn, locale: "es" })).toEqual({ kind: "next" });
    }
  });
});
