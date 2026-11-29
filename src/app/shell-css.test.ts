import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// The dashboard layout lives in unlayered rules at the end of globals.css. A stale build cache once shipped a CSS that stopped
// right before them, so the layout fell apart; this guards the SOURCE (the deploy check is "grep the built CSS", see docs/progress.md).
const css = fs.readFileSync(path.resolve(process.cwd(), "src/app/globals.css"), "utf8");

describe("dashboard shell CSS", () => {
  it("has balanced braces (an unclosed block would swallow what follows)", () => {
    expect([...css].filter((c) => c === "{").length).toBe([...css].filter((c) => c === "}").length);
  });
  it("defines the grid and the two-column desktop layout", () => {
    expect(css).toMatch(/\.app-shell\s*\{[^}]*display:\s*grid/);
    expect(css).toMatch(/@media \(min-width: 1024px\)\s*\{[^@]*\.app-shell\s*\{[^}]*grid-template-columns:\s*15rem minmax\(0, 1fr\)/);
  });
  it("keeps the sidebar, help line and tour rules", () => {
    for (const sel of [".app-main", ".app-side", ".app-side-nav", ".page-help", ".tour"]) expect(css, sel).toContain(sel);
  });
});
