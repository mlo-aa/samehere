import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { PublicReport } from "@/server/publicReport";
import ReportView from "./ReportView";

const report: PublicReport = {
  fundName: "Event fund", orgName: "Orbit Community", asset: { code: "USDC", decimals: 6 }, network: "devnet",
  totals: { incomeUnits: "50000000", paidUnits: "5000000", pendingUnits: "0", balanceUnits: "45000000", freeUnits: "45000000" },
  categories: [{ category: "venue", paidUnits: "5000000", pendingUnits: "0" }],
  payments: [{ amountUnits: "5000000", category: "venue", signature: "paySig1abcdefghijklmnop", explorerUrl: "https://explorer.test/tx/paySig1", receiptSha256: "a".repeat(64), verifiedAt: "2026-02-02T00:00:00Z" }],
  incomes: [{ amountUnits: "50000000", signature: "incSig1abcdefghijklmnop", explorerUrl: "https://explorer.test/tx/incSig1", blockTime: null }],
};
const html = (ai: boolean) => renderToStaticMarkup(<ReportView report={report} summary={{ text: "The fund received 50 USDC and paid 5 USDC.", ai }} />);

describe("ReportView", () => {
  it("shows the AI label only when the summary really came from an AI (in English and in Spanish)", () => {
    expect(html(true)).toContain("AI-generated summary");
    expect(html(false)).not.toContain("AI-generated summary");
    const es = (ai: boolean) => renderToStaticMarkup(<ReportView report={report} summary={{ text: "x", ai }} locale="es" />);
    expect(es(true)).toContain("Resumen generado con IA");
    expect(es(false)).not.toContain("Resumen generado con IA");
  });
  it("shows the figures with the asset as 'USDC (devnet)', the explorer links and the receipt hash", () => {
    const h = html(false);
    expect(h).toContain("45 USDC (devnet)");
    expect(h).toContain('href="https://explorer.test/tx/paySig1"');
    expect(h).toContain("a".repeat(64));
  });
  it("renders no <main> (the layout owns the only landmark) and offers no receipt file link", () => {
    const h = html(true);
    expect(h).not.toContain("<main");
    expect(h).not.toMatch(/\.(pdf|png|jpe?g)\b/i);
    expect(h).not.toMatch(/signed|storage\/v1/i);
  });
});

describe("ReportView with an overcommitted fund (negative figures)", () => {
  it("renders negative balance and free amounts instead of crashing", () => {
    const over: PublicReport = { ...report, totals: { incomeUnits: "1000000", paidUnits: "3000000", pendingUnits: "1000000", balanceUnits: "-2000000", freeUnits: "-3000000" } };
    const h = renderToStaticMarkup(<ReportView report={over} summary={{ text: "x", ai: false }} />);
    expect(h).toContain("-2 USDC (devnet)");
    expect(h).toContain("-3 USDC (devnet)");
  });
});
