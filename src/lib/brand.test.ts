import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { BRAND } from "@/config/brand";

// The brand is always "samehere", lower case. The two exceptions are text that is hashed or signed in fixtures, where changing a
// letter would change a pinned hash.
const EXEMPT = new Set(["src/server/demo/receiptPdf.ts", "src/chain/testing/contract.ts", "src/lib/brand.test.ts"]);
const walk = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));

describe("brand name", () => {
  it("BRAND.name is lower case", () => expect(BRAND.name).toBe("samehere"));
  it("the capitalised form never appears in the app, the README or CLAUDE.md", () => {
    const files = [...walk("src"), "README.md", "CLAUDE.md"].filter((f) => /\.(tsx?|md|css)$/.test(f) && !EXEMPT.has(f.split(path.sep).join("/")));
    const bad = files.filter((f) => /SameHere|Samehere/.test(fs.readFileSync(f, "utf8")));
    expect(bad).toEqual([]);
  });
});
