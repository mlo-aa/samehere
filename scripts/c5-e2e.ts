// C5 end to end on devnet with the REAL Solana adapters and the real server logic (in-memory database).
// 2-of-3 treasury -> fund -> liquidity at the exact boundary -> proposal -> hostile proposal refused ->
// 1 approval cannot execute -> 2 approvals -> execute -> verified on-chain -> 'pagado'.
import { Keypair, PublicKey, SystemProgram, Transaction, TransactionMessage } from "@solana/web3.js";
import { TOKEN_PROGRAM_ID, createAssociatedTokenAccountIdempotentInstruction, createTransferCheckedInstruction, createTransferInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import * as multisig from "@sqds/multisig";
import nacl from "tweetnacl";
import { createHash } from "node:crypto";
import { createSolanaReader, createSolanaSigner } from "@/chain/solana";
import { memoInstruction, signAndSend, confirmSignature, withRetry } from "@/chain/solana/common";
import type { WalletPort } from "@/chain/port";
import { MemoryProposalStore } from "@/server/memoryStores";
import { ProposalError, prepareProposal, registerProposal, syncProposal, type ExpenseRec } from "@/server/proposals";
import { RPC_URL, connection, loadKey, readState, tx as txUrl } from "./_lib";
const TEAM = { threshold: 2, members: 3 };

const wallet = (kp: Keypair): WalletPort => ({
  address: kp.publicKey.toBase58(),
  signMessage: async (m) => nacl.sign.detached(m, kp.secretKey),
  signTransaction: async (t) => { (t as Transaction).partialSign(kp); return t; },
});
const ok = (name: string, pass: boolean, detail = "") => { console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`); if (!pass) process.exitCode = 1; };
const must = async <T>(label: string, p: Promise<T>) => { try { return await p; } catch (e) { console.log(`   ${label}: ${(e as Error).message.slice(0, 110)}`); return null; } };

async function main() {
  const cfg = { rpcUrl: RPC_URL, cluster: "devnet" as const };
  const signer = createSolanaSigner(cfg), reader = createSolanaReader(cfg);
  const payer = loadKey("payer");
  const [ka, kb, kc] = ["admin-a", "admin-b", "admin-c"].map(loadKey);
  const [wa, wb] = [wallet(ka), wallet(kb)];
  const mint = new PublicKey(readState().mint);
  const asset = { code: "USDC", id: mint.toBase58(), decimals: 6 };

  const sendFromPayer = async (ixs: ReturnType<typeof SystemProgram.transfer>[]) => {
    const { blockhash, lastValidBlockHeight } = await withRetry(() => connection.getLatestBlockhash("confirmed"));
    const t = new Transaction({ feePayer: payer.publicKey, blockhash, lastValidBlockHeight }).add(...ixs);
    t.sign(payer);
    const sig = await withRetry(() => connection.sendRawTransaction(t.serialize()));
    await confirmSignature(connection, sig, lastValidBlockHeight);
  };
  if ((await connection.getBalance(ka.publicKey)) < 0.06e9) await sendFromPayer([SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: ka.publicKey, lamports: 0.06e9 })]);
  for (const k of [kb, kc]) if ((await connection.getBalance(k.publicKey)) < 0.01e9) await sendFromPayer([SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: k.publicKey, lamports: 0.01e9 })]);

  console.log("1. creating a 2-of-3 treasury on devnet...");
  const t = await signer.createTreasury({ members: [ka, kb, kc].map((k) => k.publicKey.toBase58()), threshold: 2, asset }, wa);
  console.log("   multisig", t.multisigRef, "vault", t.treasuryAddress);
  const cfgChain = await reader.getTreasuryConfig(t.multisigRef);
  ok("on-chain config: 3 members, threshold 2", cfgChain.members.length === 3 && cfgChain.threshold === 2);

  console.log("2. funding the vault with 5 USDC (devnet)...");
  {
    const { blockhash, lastValidBlockHeight } = await withRetry(() => connection.getLatestBlockhash("confirmed"));
    const x = new Transaction({ feePayer: payer.publicKey, blockhash, lastValidBlockHeight }).add(createTransferInstruction(getAssociatedTokenAddressSync(mint, payer.publicKey), getAssociatedTokenAddressSync(mint, new PublicKey(t.treasuryAddress), true), payer.publicKey, 5_000_000n));
    x.sign(payer);
    await confirmSignature(connection, await withRetry(() => connection.sendRawTransaction(x.serialize())), lastValidBlockHeight);
  }
  ok("treasury balance read from the chain", (await reader.getTreasuryBalance(t)) === "5000000", await reader.getTreasuryBalance(t));

  const recipient = Keypair.generate().publicKey; // a fresh wallet: its token account does not exist yet
  const receiptHash = createHash("sha256").update("c5 e2e receipt").digest("hex");
  const expense: ExpenseRec = { id: "exp-1", fundId: "fund-1", status: "solicitado", amountUnits: "1000000", payoutAddress: recipient.toBase58(), receiptSha256: receiptHash };
  const ledger = (budget: string) => ({ incomes: [{ fundId: "fund-1", amountUnits: budget }], expenses: [{ fundId: "fund-1", status: "solicitado" as const, amountUnits: "1000000" }], reserveUnits: "0" });
  const store = new MemoryProposalStore();
  store.seed(expense.id, "solicitado");

  console.log("3. liquidity at the exact boundary, on the real balance");
  const blocked = await must("prepare with budget 999999", prepareProposal(reader, { treasury: t, expense, ledger: ledger("999999"), hasProposal: false, declared: TEAM }));
  ok("fund free = -1 unit BLOCKS the proposal", blocked === null);
  const exact = await prepareProposal(reader, { treasury: t, expense, ledger: ledger("1000000"), hasProposal: false, declared: TEAM });
  ok("fund free = 0 units ALLOWS it", exact.amountUnits === "1000000" && exact.memo === receiptHash);

  console.log("4. creating the proposal on the chain and registering it (the chain must confirm it pays exactly this)");
  const ref = await signer.createPaymentProposal(t, exact, wa);
  await registerProposal({ reader, store }, { treasury: t, expense, ledger: ledger("1000000"), hasProposal: false, declared: TEAM, chainRef: ref.chainRef, createdBy: "member-a" });
  ok("registered, request is now 'propuesto'", store.status.get(expense.id) === "propuesto", `proposal #${ref.chainRef}`);
  const details = await reader.getProposalDetails(t, ref);
  ok("details decoded from the chain", details.to === recipient.toBase58() && details.amountUnits === "1000000" && details.memo === receiptHash);

  console.log("5. a hostile proposal: the right token transfer PLUS a hidden SOL transfer out of the vault");
  {
    const ms = await multisig.accounts.Multisig.fromAccountAddress(connection, new PublicKey(t.multisigRef));
    const index = multisig.utils.toBigInt(ms.transactionIndex) + 1n;
    const vault = new PublicKey(t.treasuryAddress), toAta = getAssociatedTokenAddressSync(mint, recipient);
    const message = new TransactionMessage({
      payerKey: vault, recentBlockhash: (await connection.getLatestBlockhash("confirmed")).blockhash,
      instructions: [
        createAssociatedTokenAccountIdempotentInstruction(vault, toAta, recipient, mint),
        createTransferCheckedInstruction(getAssociatedTokenAddressSync(mint, vault, true), mint, toAta, vault, 1_000_000n, 6, [], TOKEN_PROGRAM_ID),
        memoInstruction(receiptHash),
        SystemProgram.transfer({ fromPubkey: vault, toPubkey: Keypair.generate().publicKey, lamports: 5_000_000 }),
      ],
    });
    await signAndSend(connection, wa, [
      multisig.instructions.vaultTransactionCreate({ multisigPda: new PublicKey(t.multisigRef), transactionIndex: index, creator: ka.publicKey, vaultIndex: 0, ephemeralSigners: 0, transactionMessage: message }),
      multisig.instructions.proposalCreate({ multisigPda: new PublicKey(t.multisigRef), creator: ka.publicKey, transactionIndex: index }),
    ]);
    const hostileExpense: ExpenseRec = { ...expense, id: "exp-hostile" };
    store.seed(hostileExpense.id, "solicitado");
    let refused = "";
    try { await registerProposal({ reader, store }, { treasury: t, expense: hostileExpense, ledger: ledger("9000000"), hasProposal: false, declared: TEAM, chainRef: index.toString(), createdBy: "member-a" }); }
    catch (e) { refused = e instanceof ProposalError ? `${e.code}: ${e.message}` : (e as Error).message; }
    ok("the hostile proposal is REFUSED and nothing is recorded", refused.startsWith("not_on_chain") && store.status.get("exp-hostile") === "solicitado", refused.slice(0, 120));
  }

  console.log("6. approvals: 1 cannot execute, 2 can");
  await signer.approve(t, ref, wa);
  let state = await reader.getProposalState(t, ref);
  ok("after 1 approval: still active", state.status === "activa" && state.approvals.length === 1);
  const early = await must("execute with 1 approval", signer.execute(t, ref, wa));
  ok("execute with 1 approval is refused by the chain", early === null);
  ok("sync with 1 approval keeps it 'propuesto'", (await syncProposal({ reader, store }, { treasury: t, expense: { ...expense, status: "propuesto" }, proposal: ref, declared: TEAM })).expense === "propuesto");
  await signer.approve(t, ref, wb);
  state = await reader.getProposalState(t, ref);
  ok("after 2 approvals: approved", state.status === "aprobada" && state.approvals.length === 2);
  ok("sync moves it to 'aprobado'", (await syncProposal({ reader, store }, { treasury: t, expense: { ...expense, status: "propuesto" }, proposal: ref, declared: TEAM })).expense === "aprobado");

  console.log("7. executing and verifying on the chain");
  const { signature } = await signer.execute(t, ref, wb);
  console.log("   executed:", txUrl(signature));
  const wrong = await reader.verifyPayment(t, { to: recipient.toBase58(), amountUnits: "1000001", memo: receiptHash }, signature);
  ok("a DIFFERENT AMOUNT is not accepted (real transaction)", !wrong.ok, wrong.reason);
  const wrongMemo = await reader.verifyPayment(t, { to: recipient.toBase58(), amountUnits: "1000000", memo: "b".repeat(64) }, signature);
  ok("a different receipt memo is not accepted", !wrongMemo.ok, wrongMemo.reason);
  const wrongTo = await reader.verifyPayment(t, { to: Keypair.generate().publicKey.toBase58(), amountUnits: "1000000", memo: receiptHash }, signature);
  ok("a different recipient is not accepted", !wrongTo.ok, wrongTo.reason);
  const wrongTreasury = await reader.verifyPayment({ ...t, multisigRef: Keypair.generate().publicKey.toBase58() }, { to: recipient.toBase58(), amountUnits: "1000000", memo: receiptHash }, signature);
  ok("another multisig's view of the same transaction is not accepted", !wrongTreasury.ok, wrongTreasury.reason);
  ok("until the server verifies it, the request is NOT paid", store.status.get(expense.id) === "aprobado");
  const done = await syncProposal({ reader, store }, { treasury: t, expense: { ...expense, status: "aprobado" }, proposal: ref, declared: TEAM, clientSignature: signature });
  ok("verified on-chain -> 'pagado'", done.expense === "pagado" && done.paid?.paid === true && store.status.get(expense.id) === "pagado", JSON.stringify(done.paid));
  const rec = store.proposals.get(expense.id);
  ok("execute signature and verification time recorded", rec?.executeSignature === signature && rec?.verifiedAt instanceof Date);
  ok("vault balance went 5 -> 4 USDC (devnet)", (await reader.getTreasuryBalance(t)) === "4000000");
  console.log(process.exitCode ? "\nSOME CHECKS FAILED" : "\nALL CHECKS PASSED");
}
main().catch((e) => { console.error(e); process.exit(1); });
