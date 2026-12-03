import { describe, expect, it } from "vitest";
import { checkBudget, checkCaption, checkLinks, checkMetrics, linkLabel, photoUrlOf } from "./publicProfile";

describe("checkLinks", () => {
  it("accepts web and social links, adds https, drops blanks and repeats", () => {
    expect(checkLinks(["example.org", " https://instagram.com/casa/ ", "", "https://example.org"])).toEqual({ ok: true, links: [{ url: "https://example.org" }, { url: "https://instagram.com/casa" }] });
    expect(checkLinks(undefined)).toEqual({ ok: true, links: [] });
  });
  it("refuses other schemes, credentials, hosts without a dot, more than 5 and non-lists", () => {
    for (const bad of ["javascript:alert(1)", "ftp://x.org", "https://user:pw@x.org", "localhost", "data:text/html,hi"]) expect(checkLinks([bad]).ok, bad).toBe(false);
    expect(checkLinks(Array.from({ length: 6 }, (_, i) => `a${i}.org`)).ok).toBe(false);
    expect(checkLinks({}).ok).toBe(false);
  });
  it("labels known networks by name and the rest by host", () => {
    expect(linkLabel("https://www.instagram.com/x")).toBe("Instagram");
    expect(linkLabel("https://x.com/y")).toBe("X");
    expect(linkLabel("https://www.casa.org/a")).toBe("casa.org");
  });
});

describe("checkMetrics", () => {
  it("keeps {value, label} pairs, trims, drops empty rows", () => {
    expect(checkMetrics([{ value: " 120 ", label: "personas  asistieron" }, { value: "", label: "" }])).toEqual({ ok: true, metrics: [{ value: "120", label: "personas asistieron" }] });
  });
  it("refuses half rows, long text and more than 6", () => {
    expect(checkMetrics([{ value: "1", label: "" }]).ok).toBe(false);
    expect(checkMetrics([{ value: "x".repeat(25), label: "a" }]).ok).toBe(false);
    expect(checkMetrics([{ value: "1", label: "x".repeat(61) }]).ok).toBe(false);
    expect(checkMetrics(Array.from({ length: 7 }, () => ({ value: "1", label: "a" }))).ok).toBe(false);
    expect(checkMetrics("nope").ok).toBe(false);
  });
});

describe("caption, budget and photo URL", () => {
  it("caption is optional and at most 140", () => {
    expect(checkCaption("  ")).toEqual({ ok: true, caption: null });
    expect(checkCaption("x".repeat(141)).ok).toBe(false);
  });
  it("budget parses USDC to units, clears on empty and refuses nonsense", () => {
    expect(checkBudget("1500.5", 7)).toEqual({ ok: true, units: "15005000000" });
    expect(checkBudget("1,5", 7)).toEqual({ ok: true, units: "15000000" });
    expect(checkBudget("", 7)).toEqual({ ok: true, units: null });
    for (const bad of ["abc", "0", "-1", "1.12345678"]) expect(checkBudget(bad, 7).ok, bad).toBe(false);
  });
  it("builds the public URL of a photo", () => {
    expect(photoUrlOf("https://x.supabase.co/", "o/f/photo-0123456789ab.webp")).toBe("https://x.supabase.co/storage/v1/object/public/fund-photos/o/f/photo-0123456789ab.webp");
    expect(photoUrlOf(undefined, "a")).toBeNull();
  });
});
