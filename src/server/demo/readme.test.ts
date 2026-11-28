import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DEMO_RECEIPT_SHA256, demoScreens } from "./story";

// The README's "Demo de 3 minutos" quotes exact figures. They come from the same code the app uses; if the code
// changes and the README does not, this test fails instead of the demo failing in front of people.
const readme = fs.readFileSync(path.resolve(process.cwd(), "README.md"), "utf8");
const s = demoScreens();
const has = (text: string) => expect(readme, text).toContain(text);

describe("README: Demo de 3 minutos", () => {
  it("quotes every figure of every screen exactly", () => {
    has("Demo de 3 minutos");
    [s.incomeDetected, s.fundBeforeAssign.assigned, s.fundBeforeAssign.reserved, s.fundBeforeAssign.free, s.proposeBlocked.message, s.proposeBlocked.hint,
      s.fundAfterAssign.assigned, s.fundAfterAssign.paid, s.fundAfterAssign.reserved, s.fundAfterAssign.free,
      s.fundAfterPaid.assigned, s.fundAfterPaid.paid, s.fundAfterPaid.reserved, s.fundAfterPaid.free, s.vaultAfterPayment].forEach(has);
    ["3000", "1000", "2000", "0"].forEach((n) => has(`**${n}**`));
    has(s.publicReport.summary);
  });
  it("quotes the receipt hash the request page will show", () => has(DEMO_RECEIPT_SHA256()));
  it("names the commands that exist as package scripts", () => {
    const scripts = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), "package.json"), "utf8")).scripts as Record<string, string>;
    for (const name of ["seed:demo", "reset:demo", "demo:deposit", "demo:cosign"]) { has(`pnpm ${name}`); expect(scripts[name], name).toBeTruthy(); }
  });
  it("lists every environment variable of .env.example", () => {
    const names = fs.readFileSync(path.resolve(process.cwd(), ".env.example"), "utf8").split("\n").map((l) => /^([A-Z_]+)=/.exec(l)?.[1]).filter(Boolean) as string[];
    for (const n of names) has(`\`${n}\``);
  });
});
