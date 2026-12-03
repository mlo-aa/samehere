import { describe, expect, it } from "vitest";
import { approvalQueue, daysBetween, isStale, lastMonths, missingSigners, monthKey, monthlyFlows, summarize, windowStart } from "./opsDashboard";

const d = (s: string) => new Date(`${s}T12:00:00Z`);
const NOW = d("2026-12-15");

describe("months", () => {
  it("keys are UTC calendar months and the window is the last N ending now (across a year change)", () => {
    expect(monthKey(new Date("2026-01-31T23:59:59Z"))).toBe("2026-01");
    expect(lastMonths(NOW, 6)).toEqual(["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"]);
    expect(lastMonths(d("2026-02-10"), 4)).toEqual(["2025-11", "2025-12", "2026-01", "2026-02"]);
    expect(windowStart(NOW, 6).toISOString()).toBe("2026-07-01T00:00:00.000Z");
  });
});

describe("monthlyFlows", () => {
  const incomes = [{ amountUnits: "3000", at: d("2026-10-05") }, { amountUnits: "500", at: d("2026-12-01") }, { amountUnits: "999", at: d("2025-01-01") }];
  const paid = [{ amountUnits: "1000", at: d("2026-11-10") }, { amountUnits: "200", at: d("2026-12-10") }, { amountUnits: "300", at: d("2026-12-11") }];
  const rows = monthlyFlows({ incomes, paid, balanceNow: 2000n, now: NOW });
  it("sums deposits and Paid payments per month, ignoring anything outside the window", () => {
    const by = Object.fromEntries(rows.map((r) => [r.month, r]));
    expect(by["2026-10"]).toMatchObject({ inflow: 3000n, outflow: 0n });
    expect(by["2026-11"]).toMatchObject({ inflow: 0n, outflow: 1000n });
    expect(by["2026-12"]).toMatchObject({ inflow: 500n, outflow: 500n, net: 0n });
    expect(rows).toHaveLength(6);
  });
  it("rebuilds the end-of-month balance backwards from today's balance, so the series is consistent", () => {
    // today 2000; Dec net 0 -> end Nov 2000; Nov net -1000 -> end Oct 3000; Oct net +3000 -> end Sep 0
    expect(rows.map((r) => r.endBalance)).toEqual([0n, 0n, 0n, 3000n, 2000n, 2000n]);
    for (let i = 1; i < rows.length; i++) expect(rows[i].endBalance - rows[i].net).toBe(rows[i - 1].endBalance);
  });
});

describe("summarize: averages and runway", () => {
  const flows = (outs: bigint[], balanceNow: bigint) =>
    monthlyFlows({ incomes: [], paid: outs.map((o, i) => ({ amountUnits: o.toString(), at: d(`2026-${String(7 + i).padStart(2, "0")}-10`) })), balanceNow, now: NOW });
  it("averages the last 3 COMPLETE months (the current one is partial) and divides the balance by it", () => {
    const rows = flows([0n, 0n, 0n, 900n, 600n, 300n, 5000n].slice(1), 3000n); // Jul..Dec = 0,0,900,600,300,5000
    const s = summarize(rows, 3000n);
    expect(s.avgMonthlySpend).toBe(600n); // Sep 900, Oct 600... last 3 complete: Sep(900) Oct(600) Nov(300) -> 600
    expect(s.runwayTenths).toBe(50n);     // 3000 / 600 = 5.0 months
    expect(s.thisMonth.outflow).toBe(5000n);
    expect(s.previousMonth?.outflow).toBe(300n);
  });
  it("an organization with fewer months of history is not averaged over empty months", () => {
    const rows = flows([0n, 0n, 0n, 0n, 400n, 800n, 1n].slice(1), 1200n); // Jul..Dec = 0,0,0,400,800,1
    expect(summarize(rows, 1200n).avgMonthlySpend).toBe(600n); // (400 + 800) / 2, not / 3
    expect(summarize(rows, 1200n).runwayTenths).toBe(20n);
  });
  it("no spending yet: no runway; the average falls back to this month's payments", () => {
    const rows = flows([0n, 0n, 0n, 0n, 0n, 0n], 5000n);
    expect(summarize(rows, 5000n)).toMatchObject({ avgMonthlySpend: 0n, runwayTenths: null });
    const first = monthlyFlows({ incomes: [], paid: [{ amountUnits: "250", at: d("2026-12-02") }], balanceNow: 1000n, now: NOW });
    expect(summarize(first, 1000n)).toMatchObject({ avgMonthlySpend: 250n, runwayTenths: 40n });
  });
  it("a zero or negative balance is zero runway, not a crash", () => {
    const rows = flows([0n, 0n, 100n, 100n, 100n, 0n], 0n);
    expect(summarize(rows, 0n).runwayTenths).toBe(0n);
  });
  it("big amounts stay exact (no number): 10^30 units", () => {
    const big = 10n ** 30n;
    const rows = flows([0n, 0n, big, big, big, 0n], big * 6n);
    expect(summarize(rows, big * 6n)).toMatchObject({ avgMonthlySpend: big, runwayTenths: 60n });
  });
});

describe("days waiting and the approval queue", () => {
  it("counts whole days, never negative, and 'slow' means MORE than 3", () => {
    expect(daysBetween(d("2026-12-12"), NOW)).toBe(3);
    expect(daysBetween(new Date("2026-12-14T23:00:00Z"), new Date("2026-12-15T01:00:00Z"))).toBe(0);
    expect(daysBetween(d("2026-12-20"), NOW)).toBe(0);
    expect([2, 3, 4].map(isStale)).toEqual([false, false, true]);
  });
  it("orders by age (oldest first), with a stable tie-break, and flags the slow ones", () => {
    const q = approvalQueue([
      { id: "b", createdAt: d("2026-12-14"), amountUnits: "1" }, { id: "a", createdAt: d("2026-12-01"), amountUnits: "2" },
      { id: "c", createdAt: d("2026-12-01"), amountUnits: "3" }, { id: "d", createdAt: d("2026-12-12"), amountUnits: "4" },
    ], NOW);
    expect(q.map((r) => r.id)).toEqual(["a", "c", "d", "b"]);
    expect(q.map((r) => [r.daysWaiting, r.stale])).toEqual([[14, true], [14, true], [3, false], [1, false]]);
  });
});

describe("missingSigners", () => {
  it("lists the chain members that neither approved nor rejected", () => {
    expect(missingSigners(["A", "B", "C"], ["A"], ["C"])).toEqual(["B"]);
    expect(missingSigners(["A", "B"], [], [])).toEqual(["A", "B"]);
    expect(missingSigners(["A"], ["A", "Z"], [])).toEqual([]); // a vote from a wallet that left the team does not hide anybody
  });
});
