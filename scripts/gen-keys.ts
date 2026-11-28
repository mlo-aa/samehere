// Generates test keys in .keys/ (Solana CLI keypair format) and funds them with devnet SOL.
import { LAMPORTS_PER_SOL, SystemProgram, Transaction, sendAndConfirmTransaction } from "@solana/web3.js";
import { connection, loadOrCreateKey, sleep, addr } from "./_lib";

const NAMES = ["admin-a", "admin-b", "admin-c", "payer", "recipient"];

async function airdrop(pk: ReturnType<typeof loadOrCreateKey>["publicKey"], sol: number) {
  for (let i = 0; i < 6; i++) {
    try {
      const sig = await connection.requestAirdrop(pk, sol * LAMPORTS_PER_SOL);
      await connection.confirmTransaction(sig, "confirmed");
      return true;
    } catch (e) {
      console.log(`  airdrop attempt ${i + 1} failed: ${(e as Error).message.slice(0, 90)}`);
      await sleep(4000 * (i + 1));
    }
  }
  return false;
}

async function main() {
  const keys = Object.fromEntries(NAMES.map((n) => [n, loadOrCreateKey(n)]));
  for (const n of NAMES) console.log(n.padEnd(10), keys[n].publicKey.toBase58(), addr(keys[n].publicKey));
  const payer = keys["payer"];
  let bal = await connection.getBalance(payer.publicKey);
  console.log("payer balance (SOL):", bal / LAMPORTS_PER_SOL);
  if (bal < 2 * LAMPORTS_PER_SOL) {
    for (let k = 0; k < 3 && (await connection.getBalance(payer.publicKey)) < 4 * LAMPORTS_PER_SOL; k++) {
      console.log("airdropping 2 SOL to payer...");
      if (!(await airdrop(payer.publicKey, 2))) break;
    }
    bal = await connection.getBalance(payer.publicKey);
    console.log("payer balance (SOL):", bal / LAMPORTS_PER_SOL);
  }
  for (const n of ["admin-a", "admin-b", "admin-c"]) {
    const b = await connection.getBalance(keys[n].publicKey);
    if (b >= 0.1 * LAMPORTS_PER_SOL) continue;
    if (bal < 0.5 * LAMPORTS_PER_SOL) { console.log("payer too low to fund", n); continue; }
    const t = new Transaction().add(
      SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: keys[n].publicKey, lamports: 0.15 * LAMPORTS_PER_SOL }),
    );
    await sendAndConfirmTransaction(connection, t, [payer]);
    console.log("funded", n);
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
