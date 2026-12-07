// Seeds "Orbit Community (demo)" on Stellar TESTNET + Supabase: a real 2-of-3 treasury, a real 3000 USDC (demo token) payment by the sponsor,
// the fund and the requester's request with its receipt. It resets the previous demo organization first, so it can run again and again.
// Meant to run AFTER scripts/reset.sh (which empties the database).
//
//   pnpm seed:demo                  reset the previous demo organization and create a fresh one
//   pnpm reset:demo                 only remove the demo organization (and its receipts)
//
// Needs in .env.local: NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, NEXT_PUBLIC_STELLAR_TREASURY_WASM_HASH, DEMO_ADMIN_EMAIL (the address you sign in with).
import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import { createClient } from "@supabase/supabase-js";
import { SITE_URL } from "@/config/brand";
import { seedDemo, resetDemo } from "@/server/demo/plan";
import { STORY, usdc } from "@/server/demo/story";
import { KEYS_DIR, realDemoChain } from "./lib/demoChain";
import { supabaseDemoDb } from "./lib/demoSupabase";

dotenv.config({ path: ".env.local", quiet: true });
const t0 = Date.now();
const log = (s: string) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1).padStart(5)}s] ${s}`);

async function main() {
  const missing = ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", ...(process.argv.includes("--reset-only") ? [] : ["DEMO_ADMIN_EMAIL"])].filter((k) => !process.env[k]);
  if (missing.length) { console.error(`Missing in .env.local (or the environment): ${missing.join(", ")}`); process.exit(2); }
  const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
  const db = supabaseDemoDb(admin);

  if (process.argv.includes("--reset-only")) {
    log(`removed ${await resetDemo(db)} demo organization(s)`);
    fs.rmSync(path.join(KEYS_DIR, "demo-state.json"), { force: true });
    return;
  }

  const chain = realDemoChain();
  await chain.ensureFunds();
  const state = await seedDemo({ db, chain, adminEmail: process.env.DEMO_ADMIN_EMAIL!, log });
  fs.mkdirSync(KEYS_DIR, { recursive: true });
  fs.writeFileSync(path.join(KEYS_DIR, "demo-state.json"), JSON.stringify(state, null, 2));

  const app = process.env.NEXT_PUBLIC_APP_URL ?? SITE_URL;
  console.log(`
Demo ready.  Organization: ${STORY.org}   Fund: ${STORY.fund}   Request: ${usdc(STORY.requestUnits)} by ${STORY.requester}
  App:        ${app}/orgs/${state.orgId}
  Request:    ${app}/orgs/${state.orgId}/expenses/${state.expenseId}
  Treasury:   ${state.multisig}
  Receipt SHA-256: ${state.receiptSha256}
The sponsor's 3000 USDC (demo token) is already on the chain: "Incomes and funds" shows it as unassigned.
The three admins are throwaway testnet keys in .keys/orbit-*.json. To sign in the app, use a real organization created with your own passkey wallet.`);
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
