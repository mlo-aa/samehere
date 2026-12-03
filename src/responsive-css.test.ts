import fs from "node:fs";
import { describe, expect, it } from "vitest";

const css = fs.readFileSync("src/app/globals.css", "utf8");
const phone = css.slice(css.lastIndexOf("@media (max-width: 767px), (pointer: coarse)"));

describe("phone CSS invariants", () => {
  it("inputs are at least 16px (no iOS zoom) and 44px tall on phones", () => {
    expect(phone).toMatch(/\.input[^{]*\{[^}]*font-size:\s*16px/);
    expect(phone).toMatch(/\.input[^{]*\{[^}]*min-height:\s*44px/);
    expect(phone).toMatch(/input:not\([^)]*\), select, textarea \{ font-size: 16px/);
  });
  it("buttons and nav tabs are at least 44px tall on phones", () => {
    expect(phone).toMatch(/\.btn[^{]*\.nav-tab[^{]*\{[^}]*min-height:\s*44px/);
  });
  it("never lets the page scroll sideways", () => {
    expect(css).toMatch(/html, body \{[^}]*overflow-x:\s*clip/);
  });
});
