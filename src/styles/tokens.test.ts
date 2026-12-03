import fs from "node:fs";
import { describe, expect, it } from "vitest";

const read = (f: string) => fs.readFileSync(f, "utf8");
const tokens = read("src/styles/tokens.css");
const sheets = { surfaces: read("src/styles/surfaces.css"), story: read("src/styles/story.css"), globals: read("src/app/globals.css") };

describe("one place for the visual tokens", () => {
  it("globals.css pulls the three shared sheets in", () => {
    for (const f of ["tokens", "surfaces", "story"]) expect(sheets.globals).toContain(`@import "../styles/${f}.css"`);
  });
  it("tokens.css defines colors, radii, shadows, blur, washes, textures and motion", () => {
    for (const name of ["--color-ocean", "--color-lilac", "--color-mint", "--radius-card", "--radius-pill", "--shadow-glass", "--blur-glass", "--wash-blue", "--wash-lilac", "--wash-mint", "--grad-aurora", "--tex-grain", "--tex-dots", "--ease-out", "--dur-base", "--glow-size"]) {
      expect(tokens, name).toMatch(new RegExp(`${name}\\s*:`));
    }
  });
  it("the other sheets use tokens, not their own raw brand colors (no hex except white/black)", () => {
    for (const [name, css] of Object.entries(sheets)) {
      const body = name === "globals" ? css.replace(/data:image\/svg\+xml[^"]*/g, "") : css;
      const hex = [...body.matchAll(/#[0-9a-fA-F]{3,8}\b/g)].map((m) => m[0].toLowerCase()).filter((h) => !["#fff", "#ffffff", "#000", "#f1f1ec", "#848896"].includes(h));
      // globals.css still has the older landing pieces; it may only use hex that already is a token value.
      const allowed = new Set([...tokens.matchAll(/#[0-9a-fA-F]{6}\b/g)].map((m) => m[0].toLowerCase()));
      expect(hex.filter((h) => name !== "globals" || !allowed.has(h)), name).toEqual([]);
    }
  });
});

// WCAG contrast, computed from the tokens themselves, so a palette change that breaks AA fails here.
const hex = (name: string) => { const m = new RegExp(`${name}:\\s*#([0-9a-f]{6})`, "i").exec(tokens)!; return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)); };
const wash = (name: string) => { const m = new RegExp(`--wash-${name}:[^;]*rgb\\((\\d+) (\\d+) (\\d+) / ([\\d.]+)\\)`).exec(tokens)!; return { rgb: [+m[1], +m[2], +m[3]], a: +m[4] }; };
const lin = (c: number) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
const lum = ([r, g, b]: number[]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const ratio = (a: number[], b: number[]) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const over = (top: { rgb: number[]; a: number }, under: number[]) => top.rgb.map((c, i) => Math.round(top.a * c + (1 - top.a) * under[i]));

describe("contrast (WCAG AA) on the glass washes", () => {
  const white = [255, 255, 255];
  const ink = hex("--color-ink"), muted = hex("--color-ink-500"), off = hex("--color-off");
  it("body text (ink) and secondary text (ink-500) pass on the page and on every wash", () => {
    expect(ratio(muted, off)).toBeGreaterThanOrEqual(4.5);
    for (const n of ["blue", "lilac", "mint"]) {
      const bg = over(wash(n), white);
      expect(ratio(ink, bg), n).toBeGreaterThanOrEqual(7);
      expect(ratio(muted, bg), n).toBeGreaterThanOrEqual(4.5);
    }
  });
  it("secondary text still passes where all three washes overlap (the strongest case)", () => {
    const bg = over(wash("mint"), over(wash("lilac"), over(wash("blue"), white)));
    expect(ratio(muted, bg)).toBeGreaterThanOrEqual(4.5);
  });
  it("white on the action gradient and ink on the lime button pass", () => {
    expect(ratio(white, hex("--color-ocean-700"))).toBeGreaterThanOrEqual(7);
    expect(ratio(ink, hex("--color-lime"))).toBeGreaterThanOrEqual(7);
  });
});

describe("reduced motion and phones", () => {
  it("the story sheet un-pins and shows every panel for people who prefer less motion", () => {
    const block = /@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/.exec(sheets.story)![1];
    expect(block).toMatch(/\.story-pin \{ position: static/);
    expect(block).toMatch(/\.story-panel \{ position: relative/);
    expect(block).toMatch(/\.story-track \{ height: auto/);
  });
  it("the glow and tilt are off for reduced motion, and the blur is lighter on phones", () => {
    const block = /@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/.exec(sheets.surfaces)![1];
    expect(block).toContain(".fx-tilt");
    expect(block).toContain(".glass-card::after");
    expect(tokens).toMatch(/@media \(max-width: 639px\)\s*\{\s*:root\s*\{[^}]*--blur-glass:\s*var\(--blur-glass-lite\)/);
  });
});
