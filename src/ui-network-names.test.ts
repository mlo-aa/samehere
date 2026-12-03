import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { es } from "@/i18n/es";

const walk = (dir: string): string[] => readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? walk(p) : [p]; });

// The app names no network next to an amount, a label or a form: one discreet "Test mode" badge says it (see lib/networkMode).
describe("no network names in the UI", () => {
  const files = walk("src/app").concat(walk("src/components")).filter((f) => /\.tsx?$/.test(f) && !/\.test\./.test(f));
  it("no t(\"...\") literal or visible JSX text says devnet or testnet", () => {
    const hits: string[] = [];
    for (const f of files) {
      const src = readFileSync(f, "utf8");
      for (const m of src.matchAll(/\bt\(\s*"([^"]*)"/g)) if (/devnet|testnet/i.test(m[1])) hits.push(`${f}: ${m[1]}`);
      for (const m of src.matchAll(/>([^<>{}]*(?:devnet|testnet)[^<>{}]*)</gi)) hits.push(`${f}: ${m[1]}`);
    }
    expect(hits).toEqual([]);
  });
  it("amount helpers print the asset and nothing else", () => {
    for (const f of files) expect(readFileSync(f, "utf8"), f).not.toMatch(/\.code\} \((?:devnet|testnet|\$\{net\})\)/);
  });
  it("neither does the Spanish dictionary", () => {
    expect(Object.entries(es).filter(([k, v]) => /devnet|testnet/i.test(k + v)).map(([k]) => k)).toEqual([]);
  });
});
