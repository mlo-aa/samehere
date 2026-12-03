import { describe, expect, it } from "vitest";
import { checkProfile, initialsOf, logoUrlOf, normalizeDescription } from "./orgProfile";

describe("profile validation", () => {
  it("the description is optional, trimmed, one line, and at most 280 characters", () => {
    expect(normalizeDescription(undefined)).toBeNull();
    expect(normalizeDescription("   ")).toBeNull();
    expect(normalizeDescription("  Neighbors\n\nhelping\tneighbors  ")).toBe("Neighbors helping neighbors");
    expect(checkProfile({ name: "Orbit", description: "x".repeat(280) })).toMatchObject({ ok: true });
    expect(checkProfile({ name: "Orbit", description: "x".repeat(281) })).toEqual({ ok: false, error: "The description can have at most 280 characters." });
  });
  it("the name is required and at most 80 characters", () => {
    expect(checkProfile({ name: "  Orbit   Community " })).toEqual({ ok: true, name: "Orbit Community", description: null });
    expect(checkProfile({ name: "   " })).toEqual({ ok: false, error: "Add a name for your community." });
    expect(checkProfile({ name: 5 as never })).toMatchObject({ ok: false });
    expect(checkProfile({ name: "n".repeat(81) })).toMatchObject({ ok: false });
  });
});

describe("initials (the fallback when there is no logo)", () => {
  it("takes up to two letters from the first two words, upper case", () => {
    expect(initialsOf("Orbit Community")).toBe("OC");
    expect(initialsOf("samehere")).toBe("S");
    expect(initialsOf("  la   red de   barrio ")).toBe("LR");
    expect(initialsOf("Árbol Verde")).toBe("AV");
    expect(initialsOf("¡¡¡")).toBe("?");
    expect(initialsOf("")).toBe("?");
  });
});

describe("logoUrlOf", () => {
  it("builds the public URL of the org-logos bucket, and is null without a logo or a Supabase URL", () => {
    expect(logoUrlOf("https://x.supabase.co/", "o1/logo-ab.png")).toBe("https://x.supabase.co/storage/v1/object/public/org-logos/o1/logo-ab.png");
    expect(logoUrlOf("https://x.supabase.co", null)).toBeNull();
    expect(logoUrlOf(undefined, "o1/logo.png")).toBeNull();
    expect(logoUrlOf("https://x.supabase.co", "o1/a b.png")).toContain("a%20b.png");
  });
});
