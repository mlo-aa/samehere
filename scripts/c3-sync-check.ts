// C3 evidence on devnet: the REAL sync (Solana reader, token balance differences) against the C0 vault.
// Sends test tokens to the vault and measures how long until the income shows up; checks idempotency and the budget.
import { PublicKey, Transaction } from "@solana/web3.js";
import { createTransferInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { getChainReader } from "@/chain/registry";
import type { TreasuryRef } from "@/chain/port";
import { fundBudget } from "@/domain/liquidity";
import { formatUnits } from "@/domain/money";
import { MemoryIncomeStore, syncIncomes } from "@/server/syncIncomes";
import { connection, loadKey, readState, sleep, tx as txUrl, RPC_URL } from "./_lib";

async function main() {
  const st = readState();
  const reader = getChainReader("solana", { solana: { rpcUrl: RPC_URL, cluster: "devnet" } });
  const t: TreasuryRef = {
    chain: "solana", multisigRef: st.multisig, treasuryAddress: st.vault, threshold: 2, members: [],
    asset: { code: "USDC", id: st.mint, decimals: 6 },
  };
  const store = new MemoryIncomeStore();
  const org = { id: "demo-org", treasury: t };
  const show = (n: string, r: { fetched: number; inserted: number; pages: number }) => console.log(`${n}: fetched=${r.fetched} inserted=${r.inserted} pages=${r.pages} stored=${store.all(org.id).length}`);

  show("1. first sync       ", await syncIncomes(reader, store, org));
  show("2. second sync      ", await syncIncomes(reader, store, org));
  const before = store.all(org.id).length;

  // Send test tokens to the vault and poll like the screen does (every 10 s, but check sooner to measure).
  const payer = loadKey("payer");
  const mint = new PublicKey(st.mint);
  const amount = 12_345_678n; // 12.345678 USDC (devnet)
  const ix = createTransferInstruction(getAssociatedTokenAddressSync(mint, payer.publicKey), getAssociatedTokenAddressSync(mint, new PublicKey(st.vault), true), payer.publicKey, amount);
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
  const trx = new Transaction({ feePayer: payer.publicKey, blockhash, lastValidBlockHeight }).add(ix);
  trx.sign(payer);
  const sentAt = Date.now();
  const sig = await connection.sendRawTransaction(trx.serialize());
  console.log("3. sent", formatUnits(amount, 6), "USDC (devnet) to the vault:", txUrl(sig));

  let found = false, elapsed = 0;
  while (Date.now() - sentAt < 60_000) {
    await syncIncomes(reader, store, org);
    if (store.all(org.id).some((i) => i.chainSignature === sig)) { found = true; elapsed = (Date.now() - sentAt) / 1000; break; }
    await sleep(3000);
  }
  const got = store.all(org.id).find((i) => i.chainSignature === sig);
  console.log(`4. income appeared: ${found} after ${elapsed.toFixed(1)} s (limit 30 s) | amount=${got?.amountUnits} from=${got?.fromAddress}`);
  if (!found || elapsed >= 30 || got?.amountUnits !== amount.toString()) throw new Error("FAILED: income did not appear correctly within 30 s");

  show("5. sync again       ", await syncIncomes(reader, store, org));
  if (store.all(org.id).length !== before + 1) throw new Error("FAILED: duplicates or missing income");

  const FUND = "fund-demo";
  const rows = store.all(org.id).map((i) => ({ fundId: i.chainSignature === sig ? FUND : null, amountUnits: i.amountUnits }));
  console.log(`6. budget of the fund before assigning: 0 | after assigning this income: ${formatUnits(fundBudget(rows, FUND), 6)} USDC (devnet) | unassigned total: ${formatUnits(rows.filter((r) => !r.fundId).reduce((a, r) => a + BigInt(r.amountUnits), 0n), 6)}`);
  if (fundBudget(rows, FUND) !== amount) throw new Error("FAILED: budget does not match the assigned income");
  console.log("OK: appears < 30 s, no duplicates, assigned income adds to the budget");
}
main().catch((e) => { console.error(e); process.exit(1); });
