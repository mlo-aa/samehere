import { renderToStaticMarkup } from "react-dom/server";
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import Logo, { LogoMark, MARK_BLUE_PATH, MARK_LIME_PATH, MARK_VIEWBOX } from "./Logo";

// The approved master SVG, verbatim.
const MASTER = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 87.47"><path d="M44.14 46.58C33.77 47.68 31.19 51.06 24.31 58.48L12.17 70.98C8.09 75.19 5.72 76.21 4.59 81.46C5.17 85.95 5.3 85.76 9.66 87.47L59.69 87.41C68.52 86.27 71.56 83.99 77.75 77.63L96.21 58.7C99.78 53.5 100.79 49.5 94.16 46.48L44.14 46.58Z" fill="#CBEA4E"/><path d="M49.21 0C38.91 1.05 35.15 4.17 28.31 11.61L6.17 34.53C2.2 38.44 0.98 38.8 0 44.05C0.49 48.84 0.85 49.17 5.38 50.69L30.73 50.5C36.49 44.28 37.45 41.36 45.94 39.47L65.99 38.97C74.88 37.16 76.88 33.85 83.07 27.27L98.43 10.93C101.02 5.46 100.66 3.17 95.4 0.12L49.21 0Z" fill="#1257A6"/></svg>';
const dOf = (svg: string) => [...svg.matchAll(/ d="([^"]+)"/g)].map((m) => m[1]);

describe("the isotype is the approved master, untouched", () => {
  it("the two paths and the viewBox are byte-for-byte the master's, lime first and blue on top", () => {
    const [lime, blue] = dOf(MASTER);
    expect(MARK_LIME_PATH).toBe(lime);
    expect(MARK_BLUE_PATH).toBe(blue);
    expect(MARK_VIEWBOX).toBe("0 0 100 87.47");
    expect(dOf(renderToStaticMarkup(<LogoMark />))).toEqual([lime, blue]);
  });
  it("has a fingerprint, so any edit to the geometry is caught", () => {
    expect(createHash("sha256").update(MARK_LIME_PATH + "|" + MARK_BLUE_PATH).digest("hex")).toBe(createHash("sha256").update(dOf(MASTER).join("|")).digest("hex"));
  });
  it("the primary variant renders the master fills exactly", () => {
    const fills = [...renderToStaticMarkup(<LogoMark />).matchAll(/fill="([^"]+)"/g)].map((m) => m[1]);
    expect(fills).toEqual(["#CBEA4E", "#1257A6"]);
  });
});

describe("variants change only the fill", () => {
  const geometry = (h: string) => dOf(h);
  it("every variant uses the same two paths", () => {
    for (const v of ["primary", "mono", "negative", "mark"] as const) expect(geometry(renderToStaticMarkup(<Logo variant={v} />)), v).toEqual(dOf(MASTER));
  });
  it("mono: both forms the same color (currentColor); negative: off-white + lime; primary: lime + ocean", () => {
    const fills = (v: "mono" | "negative" | "primary") => [...renderToStaticMarkup(<Logo variant={v} />).matchAll(/<path[^>]* fill="([^"]+)"/g)].map((m) => m[1]);
    expect(fills("mono")).toEqual(["currentColor", "currentColor"]);
    expect(fills("negative")).toEqual(["#CBEA4E", "#FAFAF8"]);
    expect(fills("primary")).toEqual(["#CBEA4E", "#1257A6"]);
  });
  it("never adds an outline, a shadow or a gradient", () => {
    for (const v of ["primary", "mono", "negative", "mark"] as const) {
      const h = renderToStaticMarkup(<Logo variant={v} />);
      expect(h, v).not.toMatch(/stroke|filter|drop-shadow|box-shadow|text-shadow|gradient|<defs/i);
    }
  });
  it("the wordmark is one word, tracking -5%, with a 0.26 x text-size gap, and 'mark' has no wordmark", () => {
    const h = renderToStaticMarkup(<Logo size={40} />);
    expect(h).toContain(">samehere<");
    expect(h).toContain("letter-spacing:-0.05em");
    expect(h).toContain("gap:10.40px");
    expect(renderToStaticMarkup(<Logo variant="mark" />)).not.toContain("samehere<");
  });
  it("never smaller than 16 px", () => {
    expect(renderToStaticMarkup(<LogoMark height={4} />)).toContain('height="16"');
    expect(renderToStaticMarkup(<Logo variant="mark" size={3} />)).toContain('height="16"');
  });
});
