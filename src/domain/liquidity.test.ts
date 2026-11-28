import { describe, expect, it } from "vitest";
import { checkLiquidity, fundBudget, fundFree, fundPaid, fundSummary, openObligations, treasuryFree, type ExpenseRow, type IncomeRow } from "./liquidity";

const F = "fund-1";
const incomes: IncomeRow[] = [
  { fundId: F, amountUnits: "3000000000" },
  { fundId: "fund-2", amountUnits: "500" },
  { fundId: null, amountUnits: "999" },
];
const exp = (status: ExpenseRow["status"], amountUnits: string, fundId = F): ExpenseRow => ({ fundId, status, amountUnits });
const exp_ = exp;

describe("fund and treasury figures", () => {
  it("budget counts only incomes assigned to the fund", () => {
    expect(fundBudget(incomes, F)).toBe(3000000000n);
    expect(fundBudget(incomes, "none")).toBe(0n);
  });
  it("open obligations = solicitado + propuesto + aprobado; paid and rejected excluded", () => {
    const e = [exp("solicitado", "1"), exp("propuesto", "2"), exp("aprobado", "4"), exp("pagado", "8"), exp("rechazado", "16"), exp("solicitado", "32", "fund-2")];
    expect(openObligations(e, F)).toBe(7n);
    expect(openObligations(e)).toBe(39n);
    expect(fundPaid(e, F)).toBe(8n);
  });
  it("fund free = budget - paid - open of the fund", () => {
    const e = [exp("pagado", "1000"), exp("propuesto", "200"), exp("rechazado", "5000")];
    expect(fundFree(incomes, e, F)).toBe(3000000000n - 1000n - 200n);
  });
  it("treasury free = balance - open of the whole org - reserve", () => {
    const e = [exp("solicitado", "100"), exp("aprobado", "50", "fund-2"), exp("pagado", "7")];
    expect(treasuryFree({ balanceUnits: "1000", expenses: e, reserveUnits: "10" })).toBe(840n);
  });
});

describe("liquidity block (exact boundary: -1 blocks, 0 allows, +1 allows)", () => {
  // Fund budget 1000 and treasury balance 1000, no reserve, one expense counted as open.
  const base = { fundId: F, reserveUnits: "0", incomes: [{ fundId: F, amountUnits: "1000" }] as IncomeRow[] };
  const run = (amount: string, balance = "1000", reserve = "0") =>
    checkLiquidity({ ...base, reserveUnits: reserve, balanceUnits: balance, expenses: [exp("solicitado", amount)] });

  it("fund free = +1 allows", () => { const r = run("999"); expect(r.fundFree).toBe(1n); expect(r.allowed).toBe(true); });
  it("fund free = 0 allows", () => { const r = run("1000"); expect(r.fundFree).toBe(0n); expect(r.treasuryFree).toBe(0n); expect(r.allowed).toBe(true); });
  it("fund free = -1 blocks", () => { const r = run("1001"); expect(r.fundFree).toBe(-1n); expect(r.allowed).toBe(false); expect(r.reasons).toContain("fund"); });

  it("treasury free = +1 / 0 / -1 (fund has plenty)", () => {
    const rich = { ...base, incomes: [{ fundId: F, amountUnits: "999999" }] as IncomeRow[] };
    const t = (balance: string) => checkLiquidity({ ...rich, balanceUnits: balance, expenses: [exp("solicitado", "500")] });
    expect(t("501")).toMatchObject({ treasuryFree: 1n, allowed: true });
    expect(t("500")).toMatchObject({ treasuryFree: 0n, allowed: true });
    const blocked = t("499");
    expect(blocked).toMatchObject({ treasuryFree: -1n, allowed: false });
    expect(blocked.reasons).toEqual(["treasury"]);
  });
  it("reserve is held back from the treasury", () => {
    expect(run("1000", "1010", "10").treasuryFree).toBe(0n);
    expect(run("1000", "1010", "11").treasuryFree).toBe(-1n);
  });
  it("other funds' open obligations reduce treasury free but not fund free", () => {
    const r = checkLiquidity({
      fundId: F, incomes: [{ fundId: F, amountUnits: "1000" }], balanceUnits: "1000", reserveUnits: "0",
      expenses: [exp("solicitado", "1000"), exp("propuesto", "1", "fund-2")],
    });
    expect(r.fundFree).toBe(0n);
    expect(r.treasuryFree).toBe(-1n);
    expect(r.allowed).toBe(false);
  });
  it("both can fail at once", () => {
    const r = run("1001", "1000");
    expect(r.reasons.sort()).toEqual(["fund", "treasury"]);
  });
  it("additionalUnits checks an amount not yet in the ledger", () => {
    const common = { fundId: F, incomes: [{ fundId: F, amountUnits: "1000" }] as IncomeRow[], balanceUnits: "1000", reserveUnits: "0", expenses: [] as ExpenseRow[] };
    expect(checkLiquidity({ ...common, additionalUnits: "1000" }).allowed).toBe(true);
    expect(checkLiquidity({ ...common, additionalUnits: "1001" }).allowed).toBe(false);
  });
  it("works beyond 2^53", () => {
    const big = "90071992547409930000000000";
    const r = checkLiquidity({
      fundId: F, incomes: [{ fundId: F, amountUnits: big }], balanceUnits: big, reserveUnits: "0",
      expenses: [exp("solicitado", "90071992547409930000000001")],
    });
    expect(r.fundFree).toBe(-1n);
    expect(r.allowed).toBe(false);
  });
});

describe("fundSummary: assigned, paid, reserved and free", () => {
  it("a fund of 50 with one open request of 5 has 45 free", () => {
    const inc: IncomeRow[] = [{ fundId: F, amountUnits: "50000000" }, { fundId: null, amountUnits: "999" }, { fundId: "fund-2", amountUnits: "7" }];
    const exp = [exp_("solicitado", "5000000"), exp_("pagado", "1000000"), exp_("rechazado", "9000000"), exp_("solicitado", "3", "fund-2")];
    expect(fundSummary(inc, exp, F)).toEqual({ budget: 50000000n, paid: 1000000n, open: 5000000n, free: 44000000n });
  });
  it("always agrees with fundFree, including when the fund is overcommitted (negative free)", () => {
    const inc: IncomeRow[] = [{ fundId: F, amountUnits: "10" }];
    for (const e of [[], [exp_("aprobado", "10")], [exp_("aprobado", "11")], [exp_("pagado", "4"), exp_("propuesto", "7")]]) {
      const s = fundSummary(inc, e, F);
      expect(s.free).toBe(fundFree(inc, e, F));
      expect(s.budget - s.paid - s.open).toBe(s.free);
    }
    expect(fundSummary(inc, [exp_("aprobado", "11")], F).free).toBe(-1n);
  });
  it("an empty fund is all zeros", () => {
    expect(fundSummary([], [], F)).toEqual({ budget: 0n, paid: 0n, open: 0n, free: 0n });
  });
});
