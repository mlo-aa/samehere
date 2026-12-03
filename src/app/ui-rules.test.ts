import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { executeOutcomes, verifyOutcome } from "@/lib/expenseUi";

// globals.css imports the shared token, surface and story sheets: the rules below look at all of them.
const css = ["src/app/globals.css", ...fs.readdirSync("src/styles").filter((f) => f.endsWith(".css")).map((f) => `src/styles/${f}`)].map((f) => fs.readFileSync(f, "utf8")).join("\n");
const walk = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));

describe("reduced motion", () => {
  // Every CSS rule that starts an animation must be switched off inside a prefers-reduced-motion block.
  const reduced = [...css.matchAll(/@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/g)].map((m) => m[1]).join("\n");
  const animated = [...css.matchAll(/^\s*([.][\w-]+(?:\[[^\]]+\])?[^{]*)\{[^}]*\banimation(?:-name)?:\s*(?!none)[^;}]+/gm)].map((m) => m[1].trim());
  it("finds the animated rules", () => expect(animated.length).toBeGreaterThan(10));
  it.each(animated)("%s is turned off for people who prefer less motion", (selector) => {
    const cls = /[.]([\w-]+)/.exec(selector)![1];
    expect(reduced, selector).toContain(`.${cls}`);
  });
  it("Tailwind animations in components are motion-safe (no bare animate-*)", () => {
    const bad = walk("src").filter((f) => /\.tsx$/.test(f)).filter((f) => /(^|[\s"'`])animate-[a-z]/.test(fs.readFileSync(f, "utf8")));
    expect(bad).toEqual([]);
  });
  it("there is no root template that fades every page (the landing keeps its first paint)", () => expect(fs.existsSync("src/app/template.tsx")).toBe(false));
});

describe("payment outcomes never say verified before the server did", () => {
  it("verify: only paid === true says 'Payment verified'", () => {
    expect(verifyOutcome({ paid: true })).toEqual({ kind: "success", message: "Payment verified" });
    for (const p of [undefined, { paid: false }]) {
      const o = verifyOutcome(p);
      expect(o.kind).toBe("info");
      expect(o.message).toBe("Still checking the payment on-chain");
    }
  });
  it("execute: 'Payment executed' always, 'verified' only under the same condition", () => {
    expect(executeOutcomes({ paid: true }).map((o) => o.message)).toEqual(["Payment executed", "Payment verified"]);
    const waiting = executeOutcomes(undefined);
    expect(waiting.map((o) => o.message)).toEqual(["Payment executed", "Still checking the payment on-chain"]);
    expect(waiting.some((o) => /verified|paid/i.test(o.message))).toBe(false);
  });
});
