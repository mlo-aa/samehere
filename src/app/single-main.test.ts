import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// During a client navigation Next keeps the previous page in the DOM for a moment. If every page rendered its own
// <main>, the document briefly had two landmarks. The app has exactly one, in the root layout.
function files(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? files(path.join(dir, d.name)) : [path.join(dir, d.name)]));
}
describe("landmarks", () => {
  it("only the root layout renders <main>", () => {
    const withMain = files(path.resolve(process.cwd(), "src/app")).filter((f) => /\.(tsx|jsx)$/.test(f) && /<main[\s>]/.test(fs.readFileSync(f, "utf8")));
    expect(withMain.map((f) => path.relative(process.cwd(), f))).toEqual(["src/app/layout.tsx"]);
  });
});
