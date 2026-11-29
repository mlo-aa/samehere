import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { BRAND } from "@/config/brand";

// The brand is always "samehere", lower case. Exceptions: text that is hashed or signed in fixtures (changing a letter would change a
// pinned hash) and the real name of the Figma file in CLAUDE.md, which is spelled "SameHere — Brand Direction v1".
const FIGMA_FILE = "SameHere — Brand Direction v1";
const EXEMPT = new Set(["src/server/demo/receiptPdf.ts", "src/chain/testing/contract.ts", "src/lib/brand.test.ts"]);
const walk = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));

describe("brand name", () => {
  it("BRAND.name is lower case", () => expect(BRAND.name).toBe("samehere"));
  it("the capitalised form never appears in the app, the README or CLAUDE.md", () => {
    const files = [...walk("src"), "README.md", "CLAUDE.md"].filter((f) => /\.(tsx?|md|css)$/.test(f) && !EXEMPT.has(f.split(path.sep).join("/")));
    const bad = files.filter((f) => /SameHere|Samehere/.test(fs.readFileSync(f, "utf8").split(FIGMA_FILE).join("")));
    expect(bad).toEqual([]);
  });
  it("the Figma file name is the only capitalised mention, and only in CLAUDE.md", () => {
    expect(fs.readFileSync("CLAUDE.md", "utf8").split(FIGMA_FILE)).toHaveLength(2); // exactly one
    for (const f of [...walk("src"), "README.md"].filter((f) => /\.(tsx?|md|css)$/.test(f) && !EXEMPT.has(f.split(path.sep).join("/")))) expect(fs.readFileSync(f, "utf8"), f).not.toContain(FIGMA_FILE);
  });
});
