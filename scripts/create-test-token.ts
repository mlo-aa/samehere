// Creates the test SPL mint (6 decimals), mints to payer and prints the mint address.
import { createMint, getOrCreateAssociatedTokenAccount, mintTo } from "@solana/spl-token";
import { connection, loadKey, loadOrCreateKey, readState, writeState, addr } from "./_lib";

const DECIMALS = 6;
async function main() {
  const payer = loadKey("payer");
  const existing = readState().mint;
  if (existing) { console.log("mint already created:", existing, addr(existing)); return; }
  const mintKp = loadOrCreateKey("mint");
  const mint = await createMint(connection, payer, payer.publicKey, null, DECIMALS, mintKp);
  const ata = await getOrCreateAssociatedTokenAccount(connection, payer, mint, payer.publicKey);
  await mintTo(connection, payer, mint, ata.address, payer, 100_000n * 10n ** BigInt(DECIMALS));
  writeState({ mint: mint.toBase58() });
  console.log("mint:", mint.toBase58(), addr(mint));
  console.log("minted 100000 test USDC (devnet) to payer ATA", ata.address.toBase58());
}
main().catch((e) => { console.error(e); process.exit(1); });
