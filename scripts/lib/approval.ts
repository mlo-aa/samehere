// admin-a's approval of an existing Squads proposal (devnet test key from .keys/). It only approves, and only after
// reading from the CHAIN what the proposal really pays and comparing it with what is expected.
import { Keypair, PublicKey } from "@solana/web3.js";
import * as multisigSdk from "@sqds/multisig";
import nacl from "tweetnacl";
import { createSolanaReader, createSolanaSigner } from "@/chain/solana";
import type { TreasuryRef, WalletPort } from "@/chain/port";
import { RPC_URL, connection, loadKey, tx as txUrl } from "../_lib";

export const walletOf = (kp: Keypair): WalletPort => ({
  address: kp.publicKey.toBase58(),
  signMessage: async (m) => nacl.sign.detached(m, kp.secretKey),
  signTransaction: async (t) => { (t as { partialSign: (k: Keypair) => void }).partialSign(kp); return t; },
});

export interface ApproveInput { multisigRef: string; index: string; expectTo: string; expectAmount: string; expectMemo?: string; mint: string; yes: boolean; log?: (s: string) => void }
export type ApproveResult = { ok: true; signed: boolean; approvals: number; threshold: number; txUrl?: string } | { ok: false; problems: string[] };

export async function approveAsAdminA(i: ApproveInput): Promise<ApproveResult> {
  const log = i.log ?? (() => undefined);
  const cfg = { rpcUrl: RPC_URL, cluster: "devnet" as const };
  const reader = createSolanaReader(cfg), signer = createSolanaSigner(cfg);
  const w = walletOf(loadKey("admin-a"));
  const chainCfg = await reader.getTreasuryConfig(i.multisigRef);
  const t: TreasuryRef = { chain: "solana", multisigRef: i.multisigRef, treasuryAddress: chainCfg.treasuryAddress, threshold: chainCfg.threshold, members: chainCfg.members, asset: { code: "USDC", id: i.mint, decimals: 6 } };
  const ref = { chainRef: i.index };
  const state = await reader.getProposalState(t, ref);
  log(`proposal #${i.index}: ${state.status}, approvals ${state.approvals.length}/${state.threshold}`);
  let details;
  try { details = await reader.getProposalDetails(t, ref); } catch (e) { return { ok: false, problems: [`refused: ${(e as Error).message}`] }; }
  log(`the proposal pays (read from the chain): ${JSON.stringify(details)}`);

  const problems: string[] = [];
  if (!chainCfg.members.includes(w.address)) problems.push("admin-a is not a member of this multisig");
  if (state.status !== "activa") problems.push(`the proposal is ${state.status}, not active`);
  if (state.approvals.includes(w.address) || state.rejections.includes(w.address)) problems.push("admin-a already voted");
  if (details.to !== i.expectTo) problems.push(`recipient is ${details.to}, expected ${i.expectTo}`);
  if (details.amountUnits !== i.expectAmount) problems.push(`amount is ${details.amountUnits}, expected ${i.expectAmount}`);
  if (details.assetId !== i.mint) problems.push(`token is ${details.assetId}, expected ${i.mint}`);
  if (i.expectMemo !== undefined && details.memo !== i.expectMemo) problems.push(`memo is ${details.memo ?? "(none)"}, expected ${i.expectMemo}`);
  if (problems.length) return { ok: false, problems };
  if (!i.yes) return { ok: true, signed: false, approvals: state.approvals.length, threshold: state.threshold };

  await signer.approve(t, ref, w);
  const after = await reader.getProposalState(t, ref);
  const [proposalPda] = multisigSdk.getProposalPda({ multisigPda: new PublicKey(i.multisigRef), transactionIndex: BigInt(i.index) });
  const latest = (await connection.getSignaturesForAddress(proposalPda, { limit: 1 }, "confirmed"))[0];
  return { ok: true, signed: true, approvals: after.approvals.length, threshold: after.threshold, txUrl: latest ? txUrl(latest.signature) : undefined };
}
