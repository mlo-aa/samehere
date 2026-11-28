import { PublicKey, Transaction } from "@solana/web3.js";
import { createTransferCheckedInstruction, getAccount, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { confirmSignature, withRetry } from "@/chain/solana/common";
import { connection, loadKey, tx as txUrl } from "../_lib";

/** The sponsor's payment: test tokens from the payer to the vault's token account. Returns the explorer link. */
export async function sendDemoDeposit(vault: string, mintStr: string, units: bigint): Promise<string> {
  const payer = loadKey("payer");
  const mint = new PublicKey(mintStr);
  const from = getAssociatedTokenAddressSync(mint, payer.publicKey);
  const to = getAssociatedTokenAddressSync(mint, new PublicKey(vault), true);
  const have = (await getAccount(connection, from)).amount;
  if (have < units) throw new Error(`The payer has ${have} units of the test token, needs ${units}. Mint more with scripts/create-test-token.ts or the payer key.`);
  const { blockhash, lastValidBlockHeight } = await withRetry(() => connection.getLatestBlockhash("confirmed"));
  const t = new Transaction({ feePayer: payer.publicKey, blockhash, lastValidBlockHeight }).add(createTransferCheckedInstruction(from, mint, to, payer.publicKey, units, 6));
  t.sign(payer);
  const sig = await withRetry(() => connection.sendRawTransaction(t.serialize()));
  await confirmSignature(connection, sig, lastValidBlockHeight);
  return txUrl(sig);
}
