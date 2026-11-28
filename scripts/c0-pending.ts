// Creates a new pending payment proposal (1 approval from admin-a) to test the /c0 Phantom button.
import * as multisig from "@sqds/multisig";
import { PublicKey, TransactionMessage } from "@solana/web3.js";
import {
  TOKEN_PROGRAM_ID, createAssociatedTokenAccountIdempotentInstruction,
  createTransferCheckedInstruction, getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { connection, loadKey, readState, tx, writeState } from "./_lib";

const confirm = async (sig: string) => {
  const r = await connection.confirmTransaction(sig, "confirmed");
  if (r.value.err) throw new Error("tx failed: " + JSON.stringify(r.value.err));
  return sig;
};

async function main() {
  const st = readState();
  const [a, payer, recipient] = [loadKey("admin-a"), loadKey("payer"), loadKey("recipient")];
  const mint = new PublicKey(st.mint);
  const multisigPda = new PublicKey(st.multisig);
  const [vault] = multisig.getVaultPda({ multisigPda, index: 0 });
  const status = async (i: bigint) => {
    const [pda] = multisig.getProposalPda({ multisigPda, transactionIndex: i });
    const p = await multisig.accounts.Proposal.fromAccountAddress(connection, pda);
    return { kind: p.status.__kind, approved: p.approved.map((k) => k.toBase58()) };
  };
  if (st.pendingIndex) console.log(`proposal #${st.pendingIndex} now:`, await status(BigInt(st.pendingIndex)));

  const ms = await multisig.accounts.Multisig.fromAccountAddress(connection, multisigPda);
  const index = multisig.utils.toBigInt(ms.transactionIndex) + 1n;
  const vaultAta = getAssociatedTokenAddressSync(mint, vault, true);
  const rAta = getAssociatedTokenAddressSync(mint, recipient.publicKey);
  const message = new TransactionMessage({
    payerKey: vault,
    recentBlockhash: (await connection.getLatestBlockhash()).blockhash,
    instructions: [
      createAssociatedTokenAccountIdempotentInstruction(vault, rAta, recipient.publicKey, mint),
      createTransferCheckedInstruction(vaultAta, mint, rAta, vault, 1_000_000n, 6, [], TOKEN_PROGRAM_ID),
    ],
  });
  const s1 = await confirm(await multisig.rpc.vaultTransactionCreate({
    connection, feePayer: payer, multisigPda, transactionIndex: index, creator: a.publicKey,
    vaultIndex: 0, ephemeralSigners: 0, transactionMessage: message, memo: "c0-phantom-button", signers: [a],
  }));
  const s2 = await confirm(await multisig.rpc.proposalCreate({ connection, feePayer: payer, creator: a, multisigPda, transactionIndex: index }));
  const s3 = await confirm(await multisig.rpc.proposalApprove({ connection, feePayer: payer, member: a, multisigPda, transactionIndex: index }));
  writeState({ pendingIndex: index.toString() });
  console.log(`new pending proposal #${index}`, tx(s1), tx(s2), tx(s3));
  console.log("state:", await status(index));
}
main().catch((e) => { console.error(e); process.exit(1); });
