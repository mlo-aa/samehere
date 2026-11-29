// Rehearses the CHAIN half of the guide story on devnet with the real adapters and the real server logic, timing each step.
// The database is in memory (no Supabase needed), so it measures the chain, the verification and the liquidity rules,
// not the web screens. Costs a little devnet SOL and 3000 test tokens.
//   pnpm demo:rehearsal
import { PublicKey } from "@solana/web3.js";
import { getAccount, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { createSolanaReader, createSolanaSigner } from "@/chain/solana";
import { fundSummary } from "@/domain/liquidity";
import { createMemoryDemoDb } from "@/server/demo/memoryDb";
import { seedDemo } from "@/server/demo/plan";
import { DEMO_RECEIPT_SHA256, STORY, demoScreens, usdc } from "@/server/demo/story";
import { MemoryProposalStore } from "@/server/memoryStores";
import { ProposalError, prepareProposal, registerProposal, syncProposal, type ExpenseRec } from "@/server/proposals";
import { MemoryIncomeStore, syncIncomes } from "@/server/syncIncomes";
import { RPC_URL, connection, loadKey, sleep } from "./_lib";
import { approveAsAdminA, walletOf } from "./lib/approval";
import { realDemoChain } from "./lib/demoChain";
import { sendDemoDeposit } from "./lib/deposit";
const TEAM = { threshold: 2, members: 3 };

const rows: { step: string; seconds: number; note: string }[] = [];
async function step<T>(name: string, fn: () => Promise<T>, note: (r: T) => string = () => ""): Promise<T> {
  const t = Date.now();
  const r = await fn();
  rows.push({ step: name, seconds: (Date.now() - t) / 1000, note: note(r) });
  console.log(`${((Date.now() - t) / 1000).toFixed(1).padStart(6)} s  ${name}${note(r) ? `  | ${note(r)}` : ""}`);
  return r;
}
const check = (name: string, pass: boolean) => { console.log(`        ${pass ? "PASS" : "FAIL"}  ${name}`); if (!pass) process.exitCode = 1; };

async function main() {
  const cfg = { rpcUrl: RPC_URL, cluster: "devnet" as const };
  const reader = createSolanaReader(cfg), signer = createSolanaSigner(cfg);
  const chain = realDemoChain();
  const { db, orgs } = createMemoryDemoDb();
  const adminB = walletOf(loadKey("admin-b"));
  const wall = Date.now();
  const timedChain = { ...chain, createTreasury: () => step("seed: create the 2-of-3 multisig on devnet (Squads)", () => chain.createTreasury(), (t) => t.multisigRef.slice(0, 8) + "…") };

  await step("setup: make sure the test admins have SOL", () => chain.ensureFunds());
  const st = await step("seed: organization, admins, fund, request and receipt", () => seedDemo({ db, chain: timedChain, adminEmail: "demo@example.test" }));
  const org = orgs.get(st.orgId)!;
  const treasury = { ...org.treasury, members: [] };
  const expense: ExpenseRec = { id: st.expenseId, fundId: st.fundId, status: "solicitado", amountUnits: st.requestUnits, payoutAddress: st.requesterWallet, receiptSha256: st.receiptSha256 };
  check("the seeded receipt hash is the pinned one", st.receiptSha256 === DEMO_RECEIPT_SHA256());

  const sent = await step("The sponsor pays 3000 USDC (devnet) to the vault", () => sendDemoDeposit(st.vault, st.mint, BigInt(st.incomeUnits)), (u) => u.slice(0, 60) + "…");
  void sent;
  const store = new MemoryIncomeStore();
  const t1 = Date.now();
  let detected = 0;
  await step("the app detects the income (sync polling every 2 s; the screen polls every 10 s)", async () => {
    for (let i = 0; i < 40 && !detected; i++) { detected = (await syncIncomes(reader, store, { id: st.orgId, treasury })).inserted; if (!detected) await sleep(2000); }
  }, () => `found: ${detected > 0}`);
  check("the income appears as ONE unassigned income of 3000", store.all(st.orgId).length === 1 && store.all(st.orgId)[0].amountUnits === st.incomeUnits);
  check("syncing again does not duplicate it", (await syncIncomes(reader, store, { id: st.orgId, treasury })).inserted === 0);
  void t1;

  const ledger = (assigned: boolean) => ({ incomes: [{ fundId: assigned ? st.fundId : null, amountUnits: st.incomeUnits }], expenses: [{ fundId: st.fundId, status: "solicitado" as const, amountUnits: st.requestUnits }], reserveUnits: "0" });
  const blocked = await step("propose BEFORE assigning: blocked by liquidity", async () => {
    try { await prepareProposal(reader, { treasury, expense, ledger: ledger(false), hasProposal: false, declared: TEAM }); return null; } catch (e) { return e instanceof ProposalError ? e : null; }
  }, (e) => (e ? `${e.message} (free ${usdc(String((e.details as { fundFreeUnits: string }).fundFreeUnits))})` : "NOT BLOCKED"));
  check("blocked, free = -1000 USDC (devnet)", !!blocked && (blocked.details as { fundFreeUnits: string }).fundFreeUnits === "-1000000000");
  const card = fundSummary([{ fundId: null, amountUnits: st.incomeUnits }], ledger(false).expenses, st.fundId);
  check("the fund card before assigning: assigned 0, paid 0, reserved 1000, free -1000", card.budget === 0n && card.paid === 0n && card.open === 1000000000n && card.free === -1000000000n);

  const want = await step("assign the income to the fund, then propose: allowed", () => prepareProposal(reader, { treasury, expense, ledger: ledger(true), hasProposal: false, declared: TEAM }), (w) => `pays ${usdc(w.amountUnits)} with the receipt hash as memo`);
  const ref = await step("Phantom prompt 1: create the payment proposal (Admin B)", () => signer.createPaymentProposal(treasury, want, adminB), (r) => `proposal #${r.chainRef}`);
  const pstore = new MemoryProposalStore();
  pstore.seed(expense.id, "solicitado");
  await step("server: check on the chain that the proposal pays exactly the request, then register it", () => registerProposal({ reader, store: pstore }, { treasury, expense, ledger: ledger(true), hasProposal: false, declared: TEAM, chainRef: ref.chainRef, createdBy: "admin-b" }));
  await step("Phantom prompt 2: Admin B approves (1 of 2)", () => signer.approve(treasury, ref, adminB));
  const cos = await step("demo:cosign: admin-a approves after verifying the proposal (2 of 2)", () => approveAsAdminA({ multisigRef: st.multisig, index: ref.chainRef, expectTo: st.requesterWallet, expectAmount: st.requestUnits, expectMemo: st.receiptSha256, mint: st.mint, yes: true }), (r) => (r.ok ? `${r.approvals}/${r.threshold}` : r.problems.join("; ")));
  check("co-signature accepted", cos.ok);
  const afterApprovals = await syncProposal({ reader, store: pstore }, { treasury, expense: { ...expense, status: "propuesto" }, proposal: ref, declared: TEAM });
  check("the request is now 'aprobado'", afterApprovals.expense === "aprobado");
  const recipientAta = getAssociatedTokenAddressSync(new PublicKey(st.mint), new PublicKey(st.requesterWallet));
  const recipientBalance = async () => { try { return (await getAccount(connection, recipientAta)).amount; } catch { return 0n; } };
  const recipientBefore = await recipientBalance();
  const { signature } = await step("Phantom prompt 3: Admin B executes the payment", () => signer.execute(treasury, ref, adminB), (r) => r.signature.slice(0, 20) + "…");
  const verdict = await step("server: verify the payment on the chain and mark it paid", () => syncProposal({ reader, store: pstore }, { treasury, expense: { ...expense, status: "aprobado" }, proposal: ref, declared: TEAM, clientSignature: signature }), (r) => `${r.expense}`);
  check("'Paid · verified on-chain': the request is 'pagado'", verdict.expense === "pagado" && pstore.status.get(expense.id) === "pagado");
  const balance = await reader.getTreasuryBalance(treasury);
  check(`the vault holds ${demoScreens().vaultAfterPayment}`, balance === "2000000000");
  check("The requester's wallet received exactly 1000 USDC (devnet)", (await recipientBalance()) - recipientBefore === 1000000000n);

  const total = (Date.now() - wall) / 1000;
  console.log(`\nTotal ${total.toFixed(1)} s for ${rows.length} timed steps. Story: ${STORY.org} / ${STORY.fund} / ${STORY.requester}.`);
  console.log(process.exitCode ? "SOME CHECKS FAILED" : "ALL CHECKS PASSED");
}
main().catch((e) => { console.error(e instanceof Error ? e.stack : e); process.exit(1); });
