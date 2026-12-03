import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const read = (f: string) => fs.readFileSync(path.resolve(process.cwd(), "src/chain/solana", f), "utf8");

describe("the Pollar SDK is loaded on demand", () => {
  it("only PollarBridge imports it; pollarWallet loads that file with a dynamic import", () => {
    expect(read("pollarWallet.tsx")).not.toMatch(/from "@pollar\//);
    expect(read("pollarWallet.tsx")).toMatch(/dynamic\(\(\) => import\("\.\/PollarBridge"\)/);
    expect(read("PollarBridge.tsx")).toMatch(/from "@pollar\/react"/);
  });
  it("the SDK stylesheet is imported next to the SDK (the modal is unstyled without it) and nowhere else", () => {
    expect(read("PollarBridge.tsx")).toMatch(/^import "@pollar\/react\/styles\.css";$/m);
    expect(read("pollarWallet.tsx")).not.toMatch(/styles\.css/);
  });
  it("the bridge is rendered only when a Test mode key exists", () => {
    expect(read("pollarWallet.tsx")).toMatch(/if \(!pollarConfigured\) return <>\{children\}<\/>/);
  });
});
