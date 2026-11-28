import { describe, expect, it } from "vitest";
import { buildFundReport } from "./report";
import { describeReport, summaryFigures } from "./reportText";

const report = buildFundReport({
  fundId: "f",
  incomes: [{ id: "i", fundId: "f", amountUnits: "50000000", chainSignature: "s" }],
  expenses: [
    { id: "e1", fundId: "f", concept: "Venue", amountUnits: "5000000", status: "pagado", category: "venue", receiptSha256: null },
    { id: "e2", fundId: "f", concept: "Food", amountUnits: "2000000", status: "solicitado", category: "food", receiptSha256: null },
  ],
  payments: [{ expenseId: "e1", signature: "sig", verifiedAt: "2026-01-01T00:00:00Z" }],
});
const figures = summaryFigures(report, { code: "USDC", decimals: 6 });

describe("summary figures and the deterministic description", () => {
  it("carries only numbers: no concept, signature, hash or name can get into what an AI sees", () => {
    const json = JSON.stringify(figures);
    for (const secret of ["Venue", "Food", "sig", "e1", "e2"]) expect(json).not.toContain(secret);
    expect(figures).toMatchObject({ incomeUnits: "50000000", paidUnits: "5000000", pendingUnits: "2000000", freeUnits: "43000000", paymentCount: 1 });
  });
  it("describes exactly the figures", () => {
    const t = describeReport(figures);
    expect(t).toContain("received 50 USDC (devnet)");
    expect(t).toContain("paid 5 USDC (devnet) in 1 verified payment.");
    expect(t).toContain("2 USDC (devnet) is reserved");
    expect(t).toContain("43 USDC (devnet) is still free");
    expect(t).toContain("category is venue (5 USDC (devnet))");
  });
  it("handles an empty fund and pluralization", () => {
    const empty = describeReport(summaryFigures(buildFundReport({ fundId: "x", incomes: [], expenses: [], payments: [] }), { code: "USDC", decimals: 6 }));
    expect(empty).toContain("received 0 USDC (devnet)");
    expect(empty).toContain("0 verified payments");
    expect(empty).toContain("No money is reserved");
  });
});
