// C0: end-to-end Squads v4 risk check on devnet (2-of-3 multisig, token transfer from the vault).
import * as multisig from "@sqds/multisig";
import {
  Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction, TransactionMessage,
  sendAndConfirmTransaction,
} from "@solana/web3.js";
import {
  TOKEN_PROGRAM_ID, createAssociatedTokenAccountIdempotentInstruction,
  createTransferCheckedInstruction, getAccount, getAssociatedTokenAddressSync, transfer,
} from "@solana/spl-token";
import bs58 from "bs58";
import { addr, connection, loadKey, loadOrCreateKey, readState, tx, writeState } from "./_lib";

const DECIMALS = 6;
const { Permissions } = multisig.types;
const PAY = 1000n * 10n ** 6n; // 1000 test USDC in minimum units

async function tokenBal(ata: PublicKey): Promise<bigint> {
  try { return (await getAccount(connection, ata)).amount; } catch { return 0n; }
}

const confirm = async (sig: string) => {
  const r = await connection.confirmTransaction(sig, "confirmed");
  if (r.value.err) throw new Error("tx failed: " + JSON.stringify(r.value.err));
  return sig;
};

async function main() {
  const [a, b, c] = ["admin-a", "admin-b", "admin-c"].map(loadKey);
  const payer = loadKey("payer");
  const recipient = loadKey("recipient");
  const st = readState();
  if (!st.mint) throw new Error("Run scripts/create-test-token.ts first");
  const mint = new PublicKey(st.mint);

  // 1. Create the 2-of-3 multisig (or reuse a previous one).
  let multisigPda: PublicKey;
  if (st.multisig) {
    multisigPda = new PublicKey(st.multisig);
    console.log("reusing multisig", multisigPda.toBase58());
  } else {
    const createKey = Keypair.generate();
    [multisigPda] = multisig.getMultisigPda({ createKey: createKey.publicKey });
    const [programConfigPda] = multisig.getProgramConfigPda({});
    const programConfig = await multisig.accounts.ProgramConfig.fromAccountAddress(connection, programConfigPda);
    const sig = await multisig.rpc.multisigCreateV2({
      connection, createKey, creator: payer, multisigPda,
      configAuthority: null, timeLock: 0, threshold: 2,
      members: [a, b, c].map((k) => ({ key: k.publicKey, permissions: Permissions.all() })),
      rentCollector: null, treasury: programConfig.treasury,
    });
    await connection.confirmTransaction(sig, "confirmed");
    writeState({ multisig: multisigPda.toBase58() });
    console.log("1. multisig created", multisigPda.toBase58(), tx(sig));
  }
  const ms = await multisig.accounts.Multisig.fromAccountAddress(connection, multisigPda);
  console.log("   threshold:", ms.threshold, "members:", ms.members.length);

  // 2. Vault (index 0) + its associated token account (PDA owner => allowOwnerOffCurve).
  const [vault] = multisig.getVaultPda({ multisigPda, index: 0 });
  const vaultAta = getAssociatedTokenAddressSync(mint, vault, true);
  const payerAta = getAssociatedTokenAddressSync(mint, payer.publicKey);
  const recipientAta = getAssociatedTokenAddressSync(mint, recipient.publicKey);
  console.log("2. vault", vault.toBase58(), addr(vault));
  writeState({ vault: vault.toBase58() });
  const setup = new Transaction().add(
    createAssociatedTokenAccountIdempotentInstruction(payer.publicKey, vaultAta, vault, mint),
    // The vault pays rent for the recipient's ATA inside the proposal: it needs some SOL.
    SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: vault, lamports: 0.01 * LAMPORTS_PER_SOL }),
  );
  await sendAndConfirmTransaction(connection, setup, [payer]);

  // 3. Fund the vault with test tokens.
  if ((await tokenBal(vaultAta)) < 2n * PAY) {
    const sig = await transfer(connection, payer, payerAta, vaultAta, payer, 3n * PAY);
    console.log("3. vault funded with 3000 test USDC", tx(sig));
  }

  // 4-6. Vault transaction + proposal + approvals + execute.
  async function newPayment(label: string) {
    const fresh = await multisig.accounts.Multisig.fromAccountAddress(connection, multisigPda);
    const index = multisig.utils.toBigInt(fresh.transactionIndex) + 1n;
    const ix = [
      createAssociatedTokenAccountIdempotentInstruction(vault, recipientAta, recipient.publicKey, mint),
      createTransferCheckedInstruction(vaultAta, mint, recipientAta, vault, PAY, DECIMALS, [], TOKEN_PROGRAM_ID),
    ];
    const message = new TransactionMessage({
      payerKey: vault, recentBlockhash: (await connection.getLatestBlockhash()).blockhash, instructions: ix,
    });
    const s1 = await confirm(await multisig.rpc.vaultTransactionCreate({
      connection, feePayer: payer, multisigPda, transactionIndex: index, creator: a.publicKey,
      vaultIndex: 0, ephemeralSigners: 0, transactionMessage: message, memo: label, signers: [a],
    }));
    const s2 = await confirm(await multisig.rpc.proposalCreate({
      connection, feePayer: payer, creator: a, multisigPda, transactionIndex: index,
    }));
    console.log(`   [${label}] tx #${index} created`, tx(s1), "\n   proposal", tx(s2));
    return index;
  }
  const status = async (idx: bigint) => {
    const [pda] = multisig.getProposalPda({ multisigPda, transactionIndex: idx });
    const p = await multisig.accounts.Proposal.fromAccountAddress(connection, pda);
    return { kind: p.status.__kind, approved: p.approved.map((k) => k.toBase58()) };
  };

  const before = { vault: await tokenBal(vaultAta), recipient: await tokenBal(recipientAta) };
  console.log("4. balances before: vault", before.vault, "recipient", before.recipient);
  const idx = await newPayment("c0-main");
  await confirm(await multisig.rpc.proposalApprove({ connection, feePayer: payer, member: a, multisigPda, transactionIndex: idx }));
  console.log("   after 1 approval:", await status(idx));
  // With 1 of 2 approvals the program must reject execution with a Squads error (not a signing error).
  const early = await multisig.transactions.vaultTransactionExecute({
    connection, blockhash: (await connection.getLatestBlockhash()).blockhash, feePayer: payer.publicKey,
    multisigPda, transactionIndex: idx, member: a.publicKey,
  });
  early.sign([payer, a]);
  const sim = await connection.simulateTransaction(early, { sigVerify: false });
  const anchorLog = sim.value.logs?.find((l) => l.includes("AnchorError"));
  if (!sim.value.err || !anchorLog) throw new Error("UNEXPECTED: execute with 1 approval was not rejected by Squads");
  console.log("   execute with 1 approval rejected by Squads:", anchorLog.replace(/^.*Error Message: /, ""));
  await confirm(await multisig.rpc.proposalApprove({ connection, feePayer: payer, member: b, multisigPda, transactionIndex: idx }));
  console.log("   after 2 approvals:", await status(idx));
  const execSig = await confirm(await multisig.rpc.vaultTransactionExecute({
    connection, feePayer: payer, multisigPda, transactionIndex: idx, member: a.publicKey, signers: [a],
  }));
  console.log("5. executed", tx(execSig));

  // 6. Verify like the future server verifier: confirmed tx, success, mint, amount, destination.
  const parsed = await connection.getParsedTransaction(execSig, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
  if (!parsed || parsed.meta?.err) throw new Error("tx failed or missing: " + JSON.stringify(parsed?.meta?.err));
  const owner = recipient.publicKey.toBase58();
  const pre = parsed.meta!.preTokenBalances!.find((t) => t.owner === owner && t.mint === mint.toBase58());
  const post = parsed.meta!.postTokenBalances!.find((t) => t.owner === owner && t.mint === mint.toBase58());
  const paid = BigInt(post?.uiTokenAmount.amount ?? "0") - BigInt(pre?.uiTokenAmount.amount ?? "0");
  const after = { vault: await tokenBal(vaultAta), recipient: await tokenBal(recipientAta) };
  console.log("   balances after: vault", after.vault, "recipient", after.recipient, "| paid by tx diff:", paid);
  if (paid !== PAY || after.recipient - before.recipient !== PAY || before.vault - after.vault !== PAY)
    throw new Error("verification FAILED");
  console.log("   PAID (verified on-chain): 1000 USDC (devnet) ->", recipient.publicKey.toBase58());

  // 7. Leave a second proposal with 1 approval so /c0 can approve it with Phantom (admin-b).
  const idx2 = await newPayment("c0-phantom");
  await confirm(await multisig.rpc.proposalApprove({ connection, feePayer: payer, member: a, multisigPda, transactionIndex: idx2 }));
  writeState({ pendingIndex: idx2.toString() });
  console.log("7. pending proposal #" + idx2 + " has 1 approval (admin-a). Approve it from /c0 with admin-b in Phantom.");
  console.log("   admin-b address:", b.publicKey.toBase58());
  console.log("   admin-b secret key (base58, TEST KEY ONLY, import into Phantom):", bs58.encode(b.secretKey));
  void loadOrCreateKey;
}
main().catch((e) => { console.error(e); process.exit(1); });
