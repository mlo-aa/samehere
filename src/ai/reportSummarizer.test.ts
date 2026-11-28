import { describe, expect, it } from "vitest";
import { buildFundReport } from "@/domain/report";
import { describeReport, summaryFigures } from "@/domain/reportText";
import { UnavailableSummarizer, guardSummary, summaryFor, type ReportSummarizer } from "./reportSummarizer";

const f = summaryFigures(buildFundReport({
  fundId: "f",
  incomes: [{ id: "i", fundId: "f", amountUnits: "3000000000", chainSignature: "s" }],
  expenses: [{ id: "e", fundId: "f", concept: "c", amountUnits: "1000000000", status: "pagado", category: "venue", receiptSha256: null }],
  payments: [{ expenseId: "e", signature: "x", verifiedAt: "2026-01-01T00:00:00Z" }],
}), { code: "USDC", decimals: 6 });
const say = (t: string): ReportSummarizer => ({ summarize: async () => ({ status: "ok", text: t }) });

describe("guardSummary: an AI text may not add numbers of its own", () => {
  it("accepts a text that only uses the figures, in the usual formats", () => {
    expect(guardSummary("The fund received 3000 USDC and paid 1000 USDC in 1 payment; 2000 USDC remains free.", f).ok).toBe(true);
    expect(guardSummary("The fund received 3,000 USDC and paid 1,000.00 USDC; 2,000 USDC remains free.", f).ok).toBe(true);
  });
  it("rejects an invented or altered number", () => {
    for (const t of ["The fund received 3000 USDC and paid 1001 USDC so far.", "It paid 1000 USDC, a 25% increase over last month, and holds plenty.", "Total income reached 30000 USDC across the year, which is great."]) {
      expect(guardSummary(t, f).ok, t).toBe(false);
    }
  });
  it("rejects links, markup, and texts that are too short or too long", () => {
    for (const t of ["See https://evil.example for details about 1000 USDC paid.", "The fund paid [1000 USDC](http://x) in total.", "<b>The fund paid 1000 USDC</b> in total so far.", "Short.", "a ".repeat(400)]) {
      expect(guardSummary(t, f).ok, t).toBe(false);
    }
  });
});

describe("summaryFor: the AI label is only for text that passed the guard", () => {
  it("uses the AI text (labelled) when it is valid", async () => {
    const r = await summaryFor(f, say("The fund received 3000 USDC and has paid 1000 USDC, leaving 2000 USDC free."), describeReport);
    expect(r.ai).toBe(true);
  });
  it("falls back to the deterministic text, NOT labelled as AI, when the provider is unavailable, fails or lies", async () => {
    const lying = await summaryFor(f, say("The fund received 9999 USDC and has paid 1000 USDC in total."), describeReport);
    const down = await summaryFor(f, new UnavailableSummarizer(), describeReport);
    const boom = await summaryFor(f, { summarize: async () => { throw new Error("down"); } }, describeReport);
    for (const r of [lying, down, boom]) { expect(r.ai).toBe(false); expect(r.text).toBe(describeReport(f)); }
  });
});

describe("guardSummary with a negative figure (an overcommitted fund)", () => {
  const neg = { ...f, freeUnits: "-2000000000" };
  it("accepts a text that mentions the amount without its sign", () => {
    expect(guardSummary("The fund received 3000 USDC and paid 1000 USDC, and is overcommitted by 2000 USDC.", neg).ok).toBe(true);
  });
  it("still rejects an amount that is not in the figures", () => {
    expect(guardSummary("The fund received 3000 USDC and paid 1000 USDC, and is overcommitted by 2500 USDC.", neg).ok).toBe(false);
  });
});
