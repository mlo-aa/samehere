// Puts admin-a's APPROVAL on an existing Squads proposal. It only approves: it never executes, rejects or creates anything.
//   pnpm tsx scripts/approve-as-admin-a.ts --multisig <addr> --index <n> --expect-to <wallet> --expect-amount <units> [--expect-memo <sha256>] [--mint <mint>]        (dry run)
//   ... same command with --yes                                                                                                                                  (signs)
import { readState } from "./_lib";
import { approveAsAdminA } from "./lib/approval";

const arg = (n: string) => { const i = process.argv.indexOf(`--${n}`); return i >= 0 ? process.argv[i + 1] : undefined; };
const need = (n: string) => { const v = arg(n); if (!v) { console.error(`Missing --${n}`); process.exit(2); } return v; };

async function main() {
  const index = need("index"), expectAmount = need("expect-amount");
  if (!/^[0-9]+$/.test(index) || !/^[0-9]+$/.test(expectAmount)) { console.error("--index and --expect-amount must be whole numbers"); process.exit(2); }
  const r = await approveAsAdminA({
    multisigRef: need("multisig"), index, expectTo: need("expect-to"), expectAmount, expectMemo: arg("expect-memo"), mint: arg("mint") ?? readState().mint,
    yes: process.argv.includes("--yes"), log: console.log,
  });
  if (!r.ok) { console.error("NOT APPROVING:\n - " + r.problems.join("\n - ")); process.exit(2); }
  if (!r.signed) return console.log("\nDRY RUN: everything matches. Add --yes to sign the approval with admin-a.");
  console.log(`\napproved. approvals ${r.approvals}/${r.threshold}`);
  if (r.txUrl) console.log("approval transaction:", r.txUrl);
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
