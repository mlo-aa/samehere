// Puts admin-a's APPROVAL on an existing Squads proposal (devnet, test key from .keys/). It only approves:
// it never executes, rejects or creates anything. It reads what the proposal really pays from the CHAIN and
// refuses unless that matches what you expect, so it cannot be tricked into signing a different payment.
//
//   pnpm tsx scripts/approve-as-admin-a.ts --multisig <addr> --index <n> --expect-to <wallet> --expect-amount <units> [--expect-memo <sha256>] [--mint <mint>]        (dry run)
//   ... same command with --yes                                                                                                                                  (signs)
import { Keypair, PublicKey } from "@solana/web3.js";
import nacl from "tweetnacl";
import { createSolanaReader, createSolanaSigner } from "@/chain/solana";
import type { TreasuryRef, WalletPort } from "@/chain/port";
import * as multisigSdk from "@sqds/multisig";
import { RPC_URL, connection, loadKey, readState, tx as txUrl } from "./_lib";

const arg = (name: string) => { const i = process.argv.indexOf(`--${name}`); return i >= 0 ? process.argv[i + 1] : undefined; };
const flag = (name: string) => process.argv.includes(`--${name}`);
const need = (name: string) => { const v = arg(name); if (!v) { console.error(`Missing --${name}`); process.exit(2); } return v; };

const walletOf = (kp: Keypair): WalletPort => ({
  address: kp.publicKey.toBase58(),
  signMessage: async (m) => nacl.sign.detached(m, kp.secretKey),
  signTransaction: async (t) => { (t as { partialSign: (k: Keypair) => void }).partialSign(kp); return t; },
});

async function main() {
  const multisigRef = need("multisig"), index = need("index"), expectTo = need("expect-to"), expectAmount = need("expect-amount");
  const expectMemo = arg("expect-memo");
  if (!/^[0-9]+$/.test(index) || !/^[0-9]+$/.test(expectAmount)) { console.error("--index and --expect-amount must be whole numbers"); process.exit(2); }
  new PublicKey(multisigRef); new PublicKey(expectTo);

  const cfg = { rpcUrl: RPC_URL, cluster: "devnet" as const };
  const reader = createSolanaReader(cfg), signer = createSolanaSigner(cfg);
  const adminA = loadKey("admin-a"), w = walletOf(adminA);
  const mint = arg("mint") ?? readState().mint;
  const chainCfg = await reader.getTreasuryConfig(multisigRef);
  const t: TreasuryRef = { chain: "solana", multisigRef, treasuryAddress: chainCfg.treasuryAddress, threshold: chainCfg.threshold, members: chainCfg.members, asset: { code: "USDC", id: mint, decimals: 6 } };
  const ref = { chainRef: index };

  console.log(`multisig ${multisigRef}  (${chainCfg.members.length} members, threshold ${chainCfg.threshold})`);
  console.log(`signer   admin-a ${w.address}  member: ${chainCfg.members.includes(w.address)}`);
  const state = await reader.getProposalState(t, ref);
  console.log(`proposal #${index}: ${state.status}, approvals ${state.approvals.length}/${state.threshold} [${state.approvals.map((a) => a.slice(0, 4)).join(", ")}]`);
  let details;
  try { details = await reader.getProposalDetails(t, ref); }
  catch (e) { console.error(`REFUSED: ${(e as Error).message}`); process.exit(2); }
  console.log("the proposal pays (read from the chain):", JSON.stringify(details));

  const problems: string[] = [];
  if (!chainCfg.members.includes(w.address)) problems.push("admin-a is not a member of this multisig");
  if (state.status !== "activa") problems.push(`the proposal is ${state.status}, not active`);
  if (state.approvals.includes(w.address) || state.rejections.includes(w.address)) problems.push("admin-a already voted");
  if (details.to !== expectTo) problems.push(`recipient is ${details.to}, expected ${expectTo}`);
  if (details.amountUnits !== expectAmount) problems.push(`amount is ${details.amountUnits}, expected ${expectAmount}`);
  if (details.assetId !== mint) problems.push(`token is ${details.assetId}, expected ${mint}`);
  if (expectMemo !== undefined && details.memo !== expectMemo) problems.push(`memo is ${details.memo ?? "(none)"}, expected ${expectMemo}`);
  if (expectMemo === undefined && details.memo) console.log(`note: the proposal carries a memo (${details.memo}); pass --expect-memo to check it`);
  if (problems.length) { console.error("NOT APPROVING:\n - " + problems.join("\n - ")); process.exit(2); }

  if (!flag("yes")) { console.log("\nDRY RUN: everything matches. Add --yes to sign the approval with admin-a."); return; }
  await signer.approve(t, ref, w);
  const after = await reader.getProposalState(t, ref);
  console.log(`\napproved. proposal #${index} is now ${after.status}, approvals ${after.approvals.length}/${after.threshold}`);
  const [proposalPda] = multisigSdk.getProposalPda({ multisigPda: new PublicKey(multisigRef), transactionIndex: BigInt(index) });
  const latest = (await connection.getSignaturesForAddress(proposalPda, { limit: 1 }, "confirmed"))[0];
  if (latest) console.log("approval transaction:", txUrl(latest.signature));
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
