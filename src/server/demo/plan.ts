// Seeds the guide story. Everything is done here with throwaway testnet keys, with no manual step.
// It talks to the world only through two small ports, so its order, repeatability and privacy are testable offline.
import type { TreasuryRef } from "@/chain/port";
import { receiptSha256 } from "@/domain/receipt";
import { receiptObjectPath } from "@/domain/receiptFile";
import { DEMO_MARKER, STORY, demoReceiptPdf, usdc } from "./story";

export interface DemoDb {
  /** The user that signs in with the magic link (created if it does not exist yet). */
  ensureUser(email: string): Promise<string>;
  /** Removes every organization whose name carries the demo marker, with its receipts. Returns how many. */
  purgeDemoOrganizations(): Promise<number>;
  createOrganization(i: { userId: string; name: string; treasury: TreasuryRef; displayName: string; wallet: string }): Promise<string>;
  addMember(i: { orgId: string; displayName: string; role: "admin" | "solicitante"; wallet: string | null }): Promise<string>;
  createFund(orgId: string, name: string): Promise<string>;
  createExpense(i: { orgId: string; fundId: string; requesterId: string; concept: string; amountUnits: string; payoutAddress: string; category: string; extraction: Record<string, unknown> }): Promise<string>;
  uploadReceipt(path: string, bytes: Uint8Array, contentType: string): Promise<void>;
  setReceipt(i: { orgId: string; expenseId: string; path: string; sha256: string }): Promise<void>;
}

export interface DemoChain {
  /** A fresh 2-of-3 treasury created on Stellar testnet with the three test admin keys. */
  createTreasury(): Promise<TreasuryRef>;
  /** The sponsor's real payment into the treasury (testnet). Returns the transaction hash. */
  fundTreasury(t: TreasuryRef, units: string): Promise<string>;
  address(key: "admin-a" | "admin-b" | "admin-c" | "recipient"): string;
}

export interface DemoState {
  orgId: string; fundId: string; expenseId: string; multisig: string; vault: string; mint: string;
  requesterWallet: string; receiptSha256: string; requestUnits: string; incomeUnits: string; createdAt: string;
}

export async function resetDemo(db: DemoDb): Promise<number> { return db.purgeDemoOrganizations(); }

export async function seedDemo(deps: { db: DemoDb; chain: DemoChain; adminEmail: string; log?: (s: string) => void; now?: () => Date }): Promise<DemoState> {
  const { db, chain } = deps;
  const log = deps.log ?? (() => undefined);
  const removed = await resetDemo(db); // repeatable: a previous demo organization never survives
  log(`reset: ${removed} previous demo organization(s) removed`);

  const userId = await db.ensureUser(deps.adminEmail);
  const treasury = await chain.createTreasury();
  log(`on-chain: 2-of-3 treasury ${treasury.multisigRef}`);
  log(`on-chain: the sponsor paid ${usdc(STORY.incomeUnits)}: ${await chain.fundTreasury(treasury, STORY.incomeUnits)}`);

  // The signed-in user is shown as Admin B. (The server-side seed bypasses the signature
  // challenge because it acts as the server; in the app itself nobody becomes admin without signing.)
  const orgId = await db.createOrganization({ userId, name: STORY.org, treasury, displayName: STORY.members[1].name, wallet: chain.address("admin-b") });
  await db.addMember({ orgId, displayName: STORY.members[0].name, role: "admin", wallet: chain.address("admin-a") });
  await db.addMember({ orgId, displayName: STORY.members[2].name, role: "admin", wallet: chain.address("admin-c") });
  const requesterId = await db.addMember({ orgId, displayName: STORY.requester, role: "solicitante", wallet: null });
  const fundId = await db.createFund(orgId, STORY.fund);

  const requesterWallet = chain.address("recipient");
  const expenseId = await db.createExpense({
    orgId, fundId, requesterId, concept: STORY.concept, amountUnits: STORY.requestUnits, payoutAddress: requesterWallet, category: STORY.category,
    extraction: { source: "manual", provider: STORY.provider, amountUnits: STORY.requestUnits, currency: STORY.asset.code, date: STORY.receiptDate, category: STORY.category, amount_matches_request: true },
  });
  const bytes = demoReceiptPdf();
  const path = receiptObjectPath(orgId, expenseId, "venue-receipt.pdf");
  await db.uploadReceipt(path, bytes, "application/pdf");
  const sha256 = receiptSha256(bytes);
  await db.setReceipt({ orgId, expenseId, path, sha256 });
  log(`request: ${usdc(STORY.requestUnits)} from ${STORY.requester}, receipt SHA-256 ${sha256}`);

  return {
    orgId, fundId, expenseId, multisig: treasury.multisigRef, vault: treasury.treasuryAddress, mint: treasury.asset.id,
    requesterWallet, receiptSha256: sha256, requestUnits: STORY.requestUnits, incomeUnits: STORY.incomeUnits, createdAt: (deps.now ?? (() => new Date()))().toISOString(),
  };
}

export { DEMO_MARKER };
