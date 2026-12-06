import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// The Cavos vault only arms "Approve" while its iframe (a direct child of <body>) is fully visible: Chrome's IntersectionObserver v2 reports
// "not visible" when an ancestor has opacity, filter, backdrop-filter... So <html> and <body> must never get them (measured in Chromium).
const css = fs.readFileSync(path.resolve(process.cwd(), "src/app/globals.css"), "utf8") + fs.readFileSync(path.resolve(process.cwd(), "src/styles/surfaces.css"), "utf8");
const rules = [...css.matchAll(/(^|\})\s*([^{}@]+)\{([^{}]*)\}/g)].map((m) => ({ selector: m[2].trim(), body: m[3] }));

describe("html and body have no compositing styles", () => {
  it("no opacity, filter, backdrop-filter, transform, perspective, will-change or animation on html/body", () => {
    const bad = rules.filter((r) => r.selector.split(",").some((s) => /^(html|body|:root)(\[[^\]]*\])?$/.test(s.trim())))
      .filter((r) => /(^|;|\s)(opacity|filter|backdrop-filter|-webkit-backdrop-filter|transform|perspective|will-change|animation)\s*:/.test(r.body));
    expect(bad).toEqual([]);
  });
});
