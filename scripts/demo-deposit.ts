// The sponsor pays 3000 USDC (devnet) to the demo organization's vault: the moment the app "detects the income".
//   pnpm demo:deposit [-- --units 3000000000]
import fs from "node:fs";
import path from "node:path";
import { KEYS_DIR } from "./_lib";
import { sendDemoDeposit } from "./lib/deposit";

async function main() {
  const file = path.join(KEYS_DIR, "demo-state.json");
  if (!fs.existsSync(file)) { console.error("No demo yet: run `pnpm seed:demo` first."); process.exit(2); }
  const st = JSON.parse(fs.readFileSync(file, "utf8")) as { vault: string; mint: string; incomeUnits: string };
  const i = process.argv.indexOf("--units");
  const units = BigInt(i >= 0 ? process.argv[i + 1] : st.incomeUnits);
  const t0 = Date.now();
  console.log("Sponsor payment:", await sendDemoDeposit(st.vault, st.mint, units), `(${((Date.now() - t0) / 1000).toFixed(1)} s)`);
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
