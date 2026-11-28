import { describe, expect, it } from "vitest";
import { detectReceiptMime, MAX_RECEIPT_BYTES, isOwnReceiptPath } from "@/domain/receiptFile";
import { receiptSha256 } from "@/domain/receipt";
import { buildDemoReceiptPdf } from "./receiptPdf";
import { createMemoryDemoDb } from "./memoryDb";
import { seedDemo, resetDemo, type DemoChain } from "./plan";
import { DEMO_MARKER, DEMO_RECEIPT_SHA256, STORY, demoReceiptPdf, demoScreens } from "./story";

describe("the demo receipt", () => {
  const bytes = demoReceiptPdf();
  const text = new TextDecoder().decode(bytes);
  it("is a valid PDF the app accepts (real type from the bytes, under 5 MB)", () => {
    expect(detectReceiptMime(bytes)).toBe("application/pdf");
    expect(bytes.length).toBeLessThan(MAX_RECEIPT_BYTES);
    expect(text.startsWith("%PDF-1.4")).toBe(true);
    expect(text.trimEnd().endsWith("%%EOF")).toBe(true);
  });
  it("has a correct cross-reference table: every offset points at its object, startxref at the table", () => {
    const startxref = Number(/startxref\n(\d+)\n%%EOF/.exec(text)![1]);
    expect(text.slice(startxref, startxref + 4)).toBe("xref");
    const offsets = [...text.slice(startxref).matchAll(/(\d{10}) 00000 n /g)].map((m) => Number(m[1]));
    expect(offsets).toHaveLength(5);
    offsets.forEach((o, i) => expect(text.slice(o, o + `${i + 1} 0 obj`.length)).toBe(`${i + 1} 0 obj`));
  });
  it("is deterministic, so its SHA-256 is a constant the demo can quote", () => {
    expect(receiptSha256(demoReceiptPdf())).toBe(receiptSha256(demoReceiptPdf()));
    // Pinned: if the receipt content changes, the hash quoted in the README must change with it.
    expect(DEMO_RECEIPT_SHA256()).toBe("ca5d7bf29a0dcf8365f99c70ef2625605a79dc56333d7b939fa6538aa5e23ca8");
    expect(receiptSha256(buildDemoReceiptPdf({ provider: "x", concept: "y", amountText: "z", date: "2026-01-01", invoiceNo: "n" }))).not.toBe(DEMO_RECEIPT_SHA256());
  });
  it("shows the venue, the amount and says it is fictional", () => {
    for (const s of [STORY.provider, "1000 USDC \\(devnet\\)", "Fictional data", "demo, not a real invoice"]) expect(text).toContain(s); // parentheses are escaped inside a PDF string
  });
  it("escapes characters that would break the PDF syntax", () => {
    const t = new TextDecoder().decode(buildDemoReceiptPdf({ provider: "A (B) \\ C", concept: "ñandú", amountText: "1", date: "d", invoiceNo: "n" }));
    expect(t).toContain("A \\(B\\) \\\\ C");
    expect(t).toContain("?and?");
  });
});

// ---- in-memory ports: an organization database with receipts, and a chain that hands out new multisigs
function world() {
  const { db, orgs, files, users } = createMemoryDemoDb();
  const wallets: Record<string, string> = { "admin-a": "AdminAWallet1111", "admin-b": "AdminBWallet1111", "admin-c": "AdminCWallet1111", recipient: "RequesterWallet11" };
  let chains = 0;
  const chain: DemoChain = {
    address: (k) => wallets[k],
    createTreasury: async () => { chains++; return { chain: "solana", multisigRef: `Multisig${chains}`, treasuryAddress: `Vault${chains}`, asset: { code: "USDC", id: "MintAddr1111", decimals: 6 }, threshold: 2, members: Object.values(wallets).slice(0, 3) }; },
  };
  return { db, chain, orgs, files, users };
}

describe("seedDemo", () => {
  it("builds the guide story: org, 3 admins, the requester, the fund with NO money yet, and the requester's request with its receipt", async () => {
    const w = world();
    const s = await seedDemo({ db: w.db, chain: w.chain, adminEmail: "demo@example.test" });
    const org = w.orgs.get(s.orgId)!;
    expect(org.name).toBe("Orbit Community (demo)");
    expect(org.members.map((m) => m.name)).toEqual(["Admin B (demo)", "Admin A (demo)", "Admin C (demo)", "Requester (demo)"]);
    expect(org.members.filter((m) => m.role === "admin").map((m) => m.wallet)).toEqual(["AdminBWallet1111", "AdminAWallet1111", "AdminCWallet1111"]);
    expect(org.funds.map((f) => f.name)).toEqual(["Community Event (demo)"]);
    expect(org.expenses).toHaveLength(1);
    expect(org.expenses[0]).toMatchObject({ concept: STORY.concept, amountUnits: "1000000000", payoutAddress: "RequesterWallet11", category: "venue" });
    expect(s.incomeUnits).toBe("3000000000"); // the income is NOT seeded: it arrives on the chain during the demo
  });
  it("the receipt is in the private bucket under org/expense/file, and the stored hash is the hash of those exact bytes", async () => {
    const w = world();
    const s = await seedDemo({ db: w.db, chain: w.chain, adminEmail: "demo@example.test" });
    const exp = w.orgs.get(s.orgId)!.expenses[0] as { receipt_path: string; receipt_sha256: string };
    expect(isOwnReceiptPath(exp.receipt_path, s.orgId, s.expenseId)).toBe(true);
    expect(receiptSha256(w.files.get(exp.receipt_path)!)).toBe(exp.receipt_sha256);
    expect(s.receiptSha256).toBe(DEMO_RECEIPT_SHA256());
  });
  it("is repeatable: running it again leaves exactly ONE demo organization (new multisig, old receipts gone)", async () => {
    const w = world();
    const first = await seedDemo({ db: w.db, chain: w.chain, adminEmail: "demo@example.test" });
    const second = await seedDemo({ db: w.db, chain: w.chain, adminEmail: "demo@example.test" });
    expect([...w.orgs.values()].filter((o) => o.name.endsWith(DEMO_MARKER))).toHaveLength(1);
    expect(w.orgs.has(first.orgId)).toBe(false);
    expect(w.orgs.has(second.orgId)).toBe(true);
    expect(second.multisig).not.toBe(first.multisig);
    expect([...w.files.keys()].every((k) => k.startsWith(`${second.orgId}/`))).toBe(true);
    expect(w.users.size).toBe(1); // the same login user is reused
  });
  it("reset removes only demo organizations and never touches a real one", async () => {
    const w = world();
    await w.db.createOrganization({ userId: "u", name: "Real Community", treasury: await w.chain.createTreasury(), displayName: "x", wallet: "w" });
    await seedDemo({ db: w.db, chain: w.chain, adminEmail: "demo@example.test" });
    expect(await resetDemo(w.db)).toBe(1);
    expect([...w.orgs.values()].map((o) => o.name)).toEqual(["Real Community"]);
  });
  it("contains no real personal data: only fictional names, no email, no phone, nothing but the demo marker", async () => {
    const w = world();
    const s = await seedDemo({ db: w.db, chain: w.chain, adminEmail: "demo@example.test" });
    const org = JSON.stringify(w.orgs.get(s.orgId)).replace(/receipt_path":"[^"]*"/g, "");
    expect(org).not.toMatch(/@|\+\d|\b\d{3}[\s.-]\d{3}[\s.-]\d{4}\b/); // no email, no phone number
    for (const name of [STORY.org, STORY.sponsor, STORY.fund, STORY.requester, ...STORY.members.map((m) => m.name)]) expect(name.endsWith(DEMO_MARKER), name).toBe(true);
  });
});

describe("the figures of the demo, formatted the way the screens do (as text, including the negative one)", () => {
  it("the fund card and the blocked-proposal message format -1000 from a string without throwing", async () => {
    const { fundSummary, checkLiquidity } = await import("@/domain/liquidity");
    const { formatUnits } = await import("@/domain/money");
    const sum = fundSummary([{ fundId: null, amountUnits: STORY.incomeUnits }], [{ fundId: "f", status: "solicitado", amountUnits: STORY.requestUnits }], "f");
    expect(`${formatUnits(sum.free.toString(), 6)} USDC (devnet)`).toBe("-1000 USDC (devnet)"); // the incomes page
    const c = checkLiquidity({ fundId: "f", incomes: [], expenses: [{ fundId: "f", status: "solicitado", amountUnits: STORY.requestUnits }], balanceUnits: STORY.incomeUnits, reserveUnits: "0" });
    expect(`${formatUnits(c.fundFree.toString(), 6)}`).toBe("-1000"); // the "(free after this request: ...)" hint
  });
});

describe("the figures of the demo", () => {
  const s = demoScreens();
  it("the fund starts with no money: proposing is BLOCKED by liquidity at exactly -1000", () => {
    expect(s.fundBeforeAssign).toEqual({ assigned: "0 USDC (devnet)", paid: "0 USDC (devnet)", reserved: "1000 USDC (devnet)", free: "-1000 USDC (devnet)" });
    expect(s.proposeBlocked).toEqual({ allowed: false, message: "Not enough free money in this fund", hint: "(free after this request: -1000 USDC (devnet))" });
  });
  it("after assigning the 3000 income, 2000 are free and the proposal is allowed", () => {
    expect(s.incomeDetected).toBe("3000 USDC (devnet)");
    expect(s.fundAfterAssign).toEqual({ assigned: "3000 USDC (devnet)", paid: "0 USDC (devnet)", reserved: "1000 USDC (devnet)", free: "2000 USDC (devnet)", proposeAllowed: true });
  });
  it("after the verified payment: 3000 assigned, 1000 paid, nothing reserved, 2000 free, and the vault holds 2000", () => {
    expect(s.fundAfterPaid).toEqual({ assigned: "3000 USDC (devnet)", paid: "1000 USDC (devnet)", reserved: "0 USDC (devnet)", free: "2000 USDC (devnet)" });
    expect(s.vaultAfterPayment).toBe("2000 USDC (devnet)");
  });
  it("the public report and its summary say exactly this", () => {
    expect(s.publicReport).toEqual({
      received: "3000 USDC (devnet)", paid: "1000 USDC (devnet)", reserved: "0 USDC (devnet)", balance: "2000 USDC (devnet)", free: "2000 USDC (devnet)",
      summary: "This fund received 3000 USDC (devnet) and has paid 1000 USDC (devnet) in 1 verified payment. No money is reserved by open requests. 2000 USDC (devnet) is still free. The largest spending category is venue (1000 USDC (devnet)).",
    });
  });
});
