// Seeds the guide story on devnet + Supabase (an organization, a sponsor, a fund, a requester, 3000 and 1000), and resets it first,
// so it can be run again and again. Everything that does not need a Phantom signature happens here.
//
//   pnpm seed:demo                  reset the previous demo organization and create a fresh one
//   pnpm seed:demo -- --deposit     ... and also make the sponsor's 3000 USDC (devnet) payment right away
//   pnpm reset:demo                 only remove the demo organization (and its receipts)
//
// Needs in .env.local: NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, DEMO_ADMIN_EMAIL (the address you sign in with).
import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import { createClient } from "@supabase/supabase-js";
import { SITE_URL } from "@/config/brand";
import { seedDemo, resetDemo } from "@/server/demo/plan";
import { STORY, demoScreens, usdc } from "@/server/demo/story";
import { KEYS_DIR } from "./_lib";
import { realDemoChain } from "./lib/demoChain";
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

  if (process.argv.includes("--deposit")) {
    log("The sponsor pays 3000 USDC (devnet)...");
    const { sendDemoDeposit } = await import("./lib/deposit");
    log(`deposit: ${await sendDemoDeposit(state.vault, state.mint, BigInt(state.incomeUnits))}`);
  }
  const app = process.env.NEXT_PUBLIC_APP_URL ?? SITE_URL;
  console.log(`
Demo ready.  Organization: ${STORY.org}   Fund: ${STORY.fund}   Request: ${usdc(STORY.requestUnits)} by ${STORY.requester}
  App:        ${app}/orgs/${state.orgId}
  Request:    ${app}/orgs/${state.orgId}/expenses/${state.expenseId}
  Multisig:   ${state.multisig}
  Vault:      ${state.vault}
  Receipt SHA-256: ${state.receiptSha256}
Next:
  ${process.argv.includes("--deposit") ? "(The sponsor's payment is already on the chain.)" : "pnpm demo:deposit        # The sponsor pays 3000 USDC (devnet) to the vault"}
  pnpm demo:cosign         # after you approve with Admin B in Phantom: admin-a puts the second approval
First screen after the deposit: "Incomes and funds" shows ${demoScreens().incomeDetected} unassigned.`);
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
