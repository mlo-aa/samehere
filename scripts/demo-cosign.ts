// The second approval of the demo, from admin-a, with no arguments to copy. It finds the demo request's proposal on the
// chain (the active one that pays exactly what the request says), checks it, and only then approves. Never executes.
//   pnpm demo:cosign [-- --dry-run]
import fs from "node:fs";
import path from "node:path";
import { PublicKey } from "@solana/web3.js";
import * as multisigSdk from "@sqds/multisig";
import { createSolanaReader } from "@/chain/solana";
import { KEYS_DIR, RPC_URL, connection } from "./_lib";
import { approveAsAdminA } from "./lib/approval";

async function main() {
  const file = path.join(KEYS_DIR, "demo-state.json");
  if (!fs.existsSync(file)) { console.error("No demo yet: run `pnpm seed:demo` first."); process.exit(2); }
  const st = JSON.parse(fs.readFileSync(file, "utf8")) as { multisig: string; vault: string; mint: string; requesterWallet: string; receiptSha256: string; requestUnits: string };
  const reader = createSolanaReader({ rpcUrl: RPC_URL, cluster: "devnet" });
  const ms = await multisigSdk.accounts.Multisig.fromAccountAddress(connection, new PublicKey(st.multisig));
  const last = Number(multisigSdk.utils.toBigInt(ms.transactionIndex));
  if (last < 1) { console.error("Nobody has proposed the payment yet. Propose it in the app first."); process.exit(2); }
  const t = { chain: "solana" as const, multisigRef: st.multisig, treasuryAddress: st.vault, threshold: 2, members: [], asset: { code: "USDC", id: st.mint, decimals: 6 } };

  for (let index = last; index >= 1; index--) {
    const details = await reader.getProposalDetails(t, { chainRef: String(index) }).catch(() => null);
    if (!details || details.to !== st.requesterWallet || details.amountUnits !== st.requestUnits || details.memo !== st.receiptSha256) continue;
    const r = await approveAsAdminA({ multisigRef: st.multisig, index: String(index), expectTo: st.requesterWallet, expectAmount: st.requestUnits, expectMemo: st.receiptSha256, mint: st.mint, yes: !process.argv.includes("--dry-run"), log: console.log });
    if (!r.ok) { console.error("NOT APPROVING:\n - " + r.problems.join("\n - ")); process.exit(2); }
    console.log(r.signed ? `\nadmin-a approved proposal #${index}: ${r.approvals}/${r.threshold}${r.txUrl ? `\n${r.txUrl}` : ""}` : `\nDRY RUN: proposal #${index} matches the demo request; nothing signed.`);
    return;
  }
  console.error("No proposal on the chain pays the demo request (recipient, amount and receipt hash). Propose it in the app first.");
  process.exit(2);
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
