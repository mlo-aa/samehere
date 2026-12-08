import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const read = (f: string) => fs.readFileSync(path.resolve(process.cwd(), "src/chain/stellar/pollar", f), "utf8");

describe("the Pollar SDK is loaded on demand", () => {
  it("only PollarBridge imports it; PollarWallet loads that file with a dynamic import", () => {
    expect(read("PollarWallet.tsx")).not.toMatch(/from "@pollar\//);
    expect(read("PollarWallet.tsx")).toMatch(/dynamic\(\(\) => import\("\.\/PollarBridge"\)/);
    expect(read("PollarBridge.tsx")).toMatch(/from "@pollar\/react"/);
  });
  it("the SDK stylesheet is imported next to the SDK (the modal is unstyled without it) and nowhere else", () => {
    expect(read("PollarBridge.tsx")).toMatch(/^import "@pollar\/react\/styles\.css";$/m);
    expect(read("PollarWallet.tsx")).not.toMatch(/styles\.css/);
  });
  it("the bridge is rendered only for a signed-in person with a Test mode key", () => {
    expect(read("PollarWallet.tsx")).toMatch(/pollarConfigured && identity && <Bridge/);
  });
  it("the one-step login loads its SDK file on demand, and only the login page does", () => {
    expect(fs.readFileSync(path.resolve(process.cwd(), "src/app/login/PollarLogin.tsx"), "utf8")).toMatch(/dynamic\(\(\) => import\("@\/chain\/stellar\/pollar\/PollarLoginBridge"\), \{ ssr: false/);
    expect(fs.readFileSync(path.resolve(process.cwd(), "src/app/login/PollarLogin.tsx"), "utf8")).not.toMatch(/from "@pollar\//);
  });
  it("no other file in the app imports the Pollar SDK (the wallet bridge and the login bridge are the two), and nothing imports a wallet provider other than Pollar", () => {
    const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
    const files = walk(path.resolve(process.cwd(), "src")).filter((f) => /\.(ts|tsx)$/.test(f) && !/\.test\./.test(f));
    const bad = files.filter((f) => /from "@pollar\//.test(fs.readFileSync(f, "utf8")) && !f.endsWith("pollar/PollarBridge.tsx") && !f.endsWith("pollar/PollarLoginBridge.tsx"));
    expect(bad).toEqual([]);
    const other = files.filter((f) => /from "@(cavos|solana\/wallet-adapter)/.test(fs.readFileSync(f, "utf8")));
    expect(other).toEqual([]);
  });
});
