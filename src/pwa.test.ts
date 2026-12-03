import { readFileSync, existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import manifest from "@/app/manifest";
import { isIosBrowser } from "@/components/PwaSetup";

const sw = readFileSync("public/sw.js", "utf8");

describe("PWA manifest", () => {
  const m = manifest();
  it("is installable: name, standalone, start_url, 192/512 and a maskable icon that exist", () => {
    expect(m.name).toBe("samehere");
    expect(m.display).toBe("standalone");
    expect(m.start_url).toBe("/app");
    const sizes = (m.icons ?? []).map((i) => `${i.sizes}:${i.purpose}`);
    expect(sizes).toEqual(expect.arrayContaining(["192x192:any", "512x512:any", "512x512:maskable"]));
    for (const i of m.icons ?? []) expect(existsSync(`public${i.src}`)).toBe(true);
  });
  it("uses the token colors", () => {
    const tokens = readFileSync("src/styles/tokens.css", "utf8");
    expect(tokens).toContain(`--color-sky-100: ${m.theme_color}`);
    expect(m.background_color).toBe(m.theme_color);
  });
});

describe("service worker", () => {
  it("never touches private paths, other origins or non-GET requests", () => {
    for (const p of ["api", "app", "orgs", "auth", "invite", "login"]) expect(sw).toContain(p);
    const re = new RegExp(/const PRIVATE = (\/.*\/);/.exec(sw)![1].slice(1, -1));
    for (const path of ["/api/orgs", "/app", "/orgs/1/finance", "/auth/callback", "/invite/abc", "/login"]) expect(re.test(path)).toBe(true);
    expect(re.test("/c/casa")).toBe(false);
    expect(sw).toMatch(/req\.method !== "GET"/);
    expect(sw).toMatch(/url\.origin !== self\.location\.origin/);
  });
  it("only caches built static files and icons; pages are network-first with an offline fallback", () => {
    expect(sw).toContain("/_next/static/");
    expect(sw).toContain("/offline.html");
    expect(existsSync("public/offline.html")).toBe(true);
    expect((sw.match(/cache\.put/g) ?? []).length).toBe(1);
  });
});

describe("iOS install hint", () => {
  const safari = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1";
  it("shows in iOS Safari, not when installed or in other browsers", () => {
    expect(isIosBrowser(safari, false)).toBe(true);
    expect(isIosBrowser(safari, true)).toBe(false);
    expect(isIosBrowser(safari.replace("Version/17.0", "CriOS/120"), false)).toBe(false);
    expect(isIosBrowser("Mozilla/5.0 (Linux; Android 14)", false)).toBe(false);
  });
});
