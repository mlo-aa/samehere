import { describe, expect, it } from "vitest";
import { buildFundReport } from "@/domain/report";
import type { ExpenseStatus } from "@/domain/expense";
import { loadPublicReport, type PublicSource } from "./publicReport";

const explorer = (s: string) => `https://explorer.test/tx/${s}`;
type Inc = { id: string; fundId: string; amountUnits: string; signature: string; blockTime: string | null; payer: string; from: string };
type Exp = { id: string; fundId: string; amountUnits: string; status: ExpenseStatus; category: string | null; receiptSha256: string | null; concept: string; requester: string; payout: string; receiptPath: string };
interface Db { funds: { id: string; name: string; orgId: string; publicReport: boolean; description: string }[]; incomes: Inc[]; expenses: Exp[]; pay: { expenseId: string; signature: string; verifiedAt: string }[] }

// Poisoned data: every field that must NEVER appear on the public page carries a recognisable marker.
const SECRETS = ["Poison Person One", "Poison Concept", "Poison Provider", "WALLET_PAYOUT_SECRET", "receipts/org/exp/factura.pdf", "FROM_ADDRESS_SECRET", "Poison Sponsor", "descripcion privada", "payer@example.com"];
const sha = (c: string) => c.repeat(64);
const db = (): Db => ({
  funds: [
    { id: "f1", name: "Event fund", orgId: "o1", publicReport: true, description: "descripcion privada" },
    { id: "f2", name: "Private fund", orgId: "o1", publicReport: false, description: "x" },
    { id: "f3", name: "Other org fund", orgId: "o2", publicReport: true, description: "x" },
  ],
  incomes: [
    { id: "i1", fundId: "f1", amountUnits: "50000000", signature: "incSig1", blockTime: "2026-01-01T00:00:00Z", payer: "Poison Sponsor", from: "FROM_ADDRESS_SECRET" },
    { id: "i2", fundId: "f2", amountUnits: "777", signature: "incSigPrivate", blockTime: null, payer: "x", from: "x" },
    { id: "i3", fundId: "f3", amountUnits: "888", signature: "incSigOther", blockTime: null, payer: "x", from: "x" },
  ],
  expenses: [
    { id: "e1", fundId: "f1", amountUnits: "5000000", status: "pagado", category: "venue", receiptSha256: sha("a"), concept: "Poison Concept", requester: "Poison Person One", payout: "WALLET_PAYOUT_SECRET", receiptPath: "receipts/org/exp/factura.pdf" },
    { id: "e2", fundId: "f1", amountUnits: "2000000", status: "solicitado", category: "food", receiptSha256: sha("b"), concept: "Poison Provider", requester: "Poison Person One", payout: "WALLET_PAYOUT_SECRET", receiptPath: "receipts/org/exp/factura.pdf" },
    { id: "e3", fundId: "f1", amountUnits: "9000000", status: "rechazado", category: "venue", receiptSha256: null, concept: "x", requester: "x", payout: "x", receiptPath: "x" },
    { id: "e4", fundId: "f2", amountUnits: "1", status: "pagado", category: "other", receiptSha256: null, concept: "x", requester: "x", payout: "x", receiptPath: "x" },
  ],
  pay: [{ expenseId: "e1", signature: "paySig1", verifiedAt: "2026-02-02T00:00:00Z" }, { expenseId: "e4", signature: "paySigPrivate", verifiedAt: "2026-02-03T00:00:00Z" }],
});
// A source that returns ONLY what a real query for that fund would, and only the columns the loader asks for.
const source = (d: Db): PublicSource => ({
  getFund: async (id) => { const f = d.funds.find((x) => x.id === id); return f ? { id: f.id, name: f.name, orgId: f.orgId, publicReport: f.publicReport } : null; },
  getOrg: async (id) => (id === "o1" ? { name: "Orbit Community", asset: { code: "USDC", decimals: 6 } } : id === "o2" ? { name: "Other", asset: { code: "USDC", decimals: 6 } } : null),
  incomes: async (fid) => d.incomes.filter((i) => i.fundId === fid).map((i) => ({ id: i.id, amountUnits: i.amountUnits, signature: i.signature, blockTime: i.blockTime })),
  expenses: async (fid) => d.expenses.filter((e) => e.fundId === fid).map((e) => ({ id: e.id, amountUnits: e.amountUnits, status: e.status, category: e.category, receiptSha256: e.receiptSha256 })),
  payments: async (fid) => d.pay.filter((p) => d.expenses.find((e) => e.id === p.expenseId)?.fundId === fid),
});

describe("public report: nothing private gets out", () => {
  it("contains none of the poisoned values (names, concepts, providers, payout and sender addresses, file paths, labels, descriptions)", async () => {
    const r = await loadPublicReport(source(db()), "f1", explorer);
    const json = JSON.stringify(r);
    for (const s of SECRETS) expect(json, s).not.toContain(s);
    expect(r).not.toBeNull();
  });
  it("has exactly the allowed shape, nothing more", async () => {
    const r = (await loadPublicReport(source(db()), "f1", explorer))!;
    expect(Object.keys(r).sort()).toEqual(["asset", "categories", "fundName", "incomes", "network", "orgName", "payments", "totals"]);
    expect(Object.keys(r.payments[0]).sort()).toEqual(["amountUnits", "category", "explorerUrl", "receiptSha256", "signature", "verifiedAt"]);
    expect(Object.keys(r.incomes[0]).sort()).toEqual(["amountUnits", "blockTime", "explorerUrl", "signature"]);
    expect(Object.keys(r.totals).sort()).toEqual(["balanceUnits", "freeUnits", "incomeUnits", "paidUnits", "pendingUnits"]);
  });
  it("a private fund and a fund that does not exist are indistinguishable (both null)", async () => {
    expect(await loadPublicReport(source(db()), "f2", explorer)).toBeNull();
    expect(await loadPublicReport(source(db()), "does-not-exist", explorer)).toBeNull();
  });
  it("toggling a fund to private takes the report down", async () => {
    const d = db();
    expect(await loadPublicReport(source(d), "f1", explorer)).not.toBeNull();
    d.funds[0].publicReport = false;
    expect(await loadPublicReport(source(d), "f1", explorer)).toBeNull();
  });
  it("never mixes in another fund's or another organization's money", async () => {
    const r = (await loadPublicReport(source(db()), "f1", explorer))!;
    expect(JSON.stringify(r)).not.toMatch(/incSigPrivate|incSigOther|paySigPrivate/);
    expect(r.totals.incomeUnits).toBe("50000000");
  });
});

describe("report = ledger", () => {
  it("each figure equals what the books say, with signatures and receipt hashes linked", async () => {
    const r = (await loadPublicReport(source(db()), "f1", explorer))!;
    expect(r.totals).toEqual({ incomeUnits: "50000000", paidUnits: "5000000", pendingUnits: "2000000", balanceUnits: "45000000", freeUnits: "43000000" });
    expect(r.categories).toEqual([{ category: "food", paidUnits: "0", pendingUnits: "2000000" }, { category: "venue", paidUnits: "5000000", pendingUnits: "0" }]);
    expect(r.payments).toEqual([{ amountUnits: "5000000", category: "venue", signature: "paySig1", explorerUrl: explorer("paySig1"), receiptSha256: sha("a"), verifiedAt: "2026-02-02T00:00:00Z" }]);
    expect(r.incomes).toEqual([{ amountUnits: "50000000", signature: "incSig1", explorerUrl: explorer("incSig1"), blockTime: "2026-01-01T00:00:00Z" }]);
  });

  // Randomized ledgers against a naive reference computed independently of buildFundReport.
  it("holds for 300 random ledgers (income - paid = balance, balance - pending = free, categories and payments add up)", async () => {
    let seed = 12345;
    const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
    const statuses: ExpenseStatus[] = ["solicitado", "propuesto", "aprobado", "pagado", "rechazado"];
    const cats = ["venue", "food", "travel", null];
    for (let round = 0; round < 300; round++) {
      const d = db();
      d.incomes = Array.from({ length: rnd(5) }, (_, k) => ({ id: `i${k}`, fundId: "f1", amountUnits: String(rnd(10 ** 9) * 1000 + rnd(1000)), signature: `s${k}`, blockTime: null, payer: "", from: "" }));
      d.expenses = Array.from({ length: rnd(8) }, (_, k) => ({ id: `e${k}`, fundId: "f1", amountUnits: String(rnd(10 ** 8) + 1), status: statuses[rnd(5)], category: cats[rnd(4)], receiptSha256: rnd(2) ? sha("c") : null, concept: "", requester: "", payout: "", receiptPath: "" }));
      d.pay = d.expenses.filter((e) => e.status === "pagado").map((e) => ({ expenseId: e.id, signature: `p${e.id}`, verifiedAt: `2026-01-0${1 + rnd(9)}T00:00:00Z` }));
      const r = (await loadPublicReport(source(d), "f1", explorer))!;

      const sum = (xs: { amountUnits: string }[]) => xs.reduce((a, x) => a + BigInt(x.amountUnits), 0n);
      const income = sum(d.incomes), paid = sum(d.expenses.filter((e) => e.status === "pagado")), pending = sum(d.expenses.filter((e) => ["solicitado", "propuesto", "aprobado"].includes(e.status)));
      expect(r.totals).toEqual({ incomeUnits: String(income), paidUnits: String(paid), pendingUnits: String(pending), balanceUnits: String(income - paid), freeUnits: String(income - paid - pending) });
      expect(r.categories.reduce((a, c) => a + BigInt(c.paidUnits), 0n)).toBe(paid);
      expect(r.categories.reduce((a, c) => a + BigInt(c.pendingUnits), 0n)).toBe(pending);
      expect(sum(r.payments)).toBe(paid);
      expect(r.payments).toHaveLength(d.expenses.filter((e) => e.status === "pagado").length);
      expect(sum(r.incomes)).toBe(income);
      // and it agrees with the pure report function
      const ref = buildFundReport({ fundId: "f1", incomes: d.incomes.map((i) => ({ id: i.id, fundId: "f1", amountUnits: i.amountUnits, chainSignature: i.signature })), expenses: d.expenses.map((e) => ({ id: e.id, fundId: "f1", concept: "", amountUnits: e.amountUnits, status: e.status, category: e.category, receiptSha256: e.receiptSha256 })), payments: d.pay.map((p) => ({ expenseId: p.expenseId, signature: p.signature, verifiedAt: p.verifiedAt })) });
      expect(r.totals.freeUnits).toBe(ref.freeUnits);
    }
  });
});
