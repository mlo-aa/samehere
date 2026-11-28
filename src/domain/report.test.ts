import { describe, expect, it } from "vitest";
import { buildFundReport, UNCATEGORIZED, type Ledger } from "./report";

const F = "f1";
const H = "a".repeat(64);
const ledger: Ledger = {
  fundId: F,
  incomes: [
    { id: "i1", fundId: F, amountUnits: "3000000000", chainSignature: "s1" },
    { id: "i2", fundId: F, amountUnits: "500000000", chainSignature: "s2" },
    { id: "i3", fundId: "other", amountUnits: "999", chainSignature: "s3" },
    { id: "i4", fundId: null, amountUnits: "888", chainSignature: "s4" },
  ],
  expenses: [
    { id: "e1", fundId: F, concept: "Venue", amountUnits: "1000000000", status: "pagado", category: "venue", receiptSha256: H },
    { id: "e2", fundId: F, concept: "Catering", amountUnits: "300000000", status: "pagado", category: "food", receiptSha256: null },
    { id: "e3", fundId: F, concept: "Sound", amountUnits: "200000000", status: "aprobado", category: "venue", receiptSha256: null },
    { id: "e4", fundId: F, concept: "Merch", amountUnits: "50000000", status: "solicitado", category: null, receiptSha256: null },
    { id: "e5", fundId: F, concept: "Rejected", amountUnits: "7000000000", status: "rechazado", category: "venue", receiptSha256: null },
    { id: "e6", fundId: "other", concept: "Other fund", amountUnits: "1", status: "pagado", category: "x", receiptSha256: null },
  ],
  payments: [
    { expenseId: "e1", signature: "sigA", verifiedAt: "2026-01-02T00:00:00Z" },
    { expenseId: "e2", signature: "sigB", verifiedAt: "2026-01-01T00:00:00Z" },
  ],
};

describe("buildFundReport", () => {
  const r = buildFundReport(ledger);
  it("figures match the ledger", () => {
    expect(r.totalIncomeUnits).toBe("3500000000");
    expect(r.paidUnits).toBe("1300000000");
    expect(r.pendingUnits).toBe("250000000");
    expect(r.balanceUnits).toBe("2200000000");
    expect(r.freeUnits).toBe("1950000000");
  });
  it("categories add up to paid and pending; rejected counts nowhere", () => {
    const paid = r.expensesByCategory.reduce((a, c) => a + BigInt(c.paidUnits), 0n);
    const pending = r.expensesByCategory.reduce((a, c) => a + BigInt(c.pendingUnits), 0n);
    expect(paid.toString()).toBe(r.paidUnits);
    expect(pending.toString()).toBe(r.pendingUnits);
    expect(r.expensesByCategory).toEqual([
      { category: "food", paidUnits: "300000000", pendingUnits: "0" },
      { category: UNCATEGORIZED, paidUnits: "0", pendingUnits: "50000000" },
      { category: "venue", paidUnits: "1000000000", pendingUnits: "200000000" },
    ]);
  });
  it("payments list carries signature and receipt hash, ordered by verification time", () => {
    expect(r.payments.map((p) => p.signature)).toEqual(["sigB", "sigA"]);
    expect(r.payments.find((p) => p.expenseId === "e1")?.receiptSha256).toBe(H);
    expect(r.payments.reduce((a, p) => a + BigInt(p.amountUnits), 0n).toString()).toBe(r.paidUnits);
  });
  it("balance = income - paid and free = balance - pending hold for any ledger", () => {
    expect(BigInt(r.totalIncomeUnits) - BigInt(r.paidUnits)).toBe(BigInt(r.balanceUnits));
    expect(BigInt(r.balanceUnits) - BigInt(r.pendingUnits)).toBe(BigInt(r.freeUnits));
  });
  it("an empty fund reports zeros", () => {
    const e = buildFundReport({ fundId: "x", incomes: [], expenses: [], payments: [] });
    expect(e).toMatchObject({ totalIncomeUnits: "0", paidUnits: "0", pendingUnits: "0", balanceUnits: "0", freeUnits: "0", payments: [] });
  });
  it("refuses an inconsistent ledger: paid without a verified payment", () => {
    expect(() => buildFundReport({ ...ledger, payments: [] })).toThrow(/no verified payment/);
  });
  it("refuses a payment for an expense that is not paid", () => {
    expect(() => buildFundReport({ ...ledger, payments: [...ledger.payments, { expenseId: "e3", signature: "x", verifiedAt: "2026-01-03T00:00:00Z" }] })).toThrow(/not paid/);
  });
  it("refuses duplicate payments", () => {
    expect(() => buildFundReport({ ...ledger, payments: [...ledger.payments, ledger.payments[0]] })).toThrow(/Duplicate/);
  });
  it("does not expose personal data (no requester or file fields in the output)", () => {
    expect(JSON.stringify(r)).not.toMatch(/requester|receiptPath|receipt_path/);
  });
});
