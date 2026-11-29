import { describe, expect, it } from "vitest";
import type { ExpenseStatus } from "./expense";
import { countByStatus, EVENT_LABEL, openCount, orgTotals } from "./overview";

const inc = (fundId: string | null, amountUnits: string) => ({ fundId, amountUnits });
const exp = (fundId: string, status: "solicitado" | "propuesto" | "aprobado" | "pagado" | "rechazado", amountUnits: string) => ({ fundId, status, amountUnits });

describe("orgTotals (the demo story)", () => {
  it("3000 received and assigned, 1000 paid: free 2000, nothing reserved", () => {
    const t = orgTotals([inc("f", "3000000000")], [exp("f", "pagado", "1000000000")], ["f"]);
    expect(t).toEqual({ received: 3000000000n, unassigned: 0n, assigned: 3000000000n, paid: 1000000000n, reserved: 0n, free: 2000000000n });
  });
  it("an unassigned deposit is received but not free; open requests reserve; rejected ones do not", () => {
    const t = orgTotals([inc(null, "500"), inc("f", "1000")], [exp("f", "solicitado", "300"), exp("f", "rechazado", "999"), exp("f", "aprobado", "100")], ["f"]);
    expect(t.received).toBe(1500n);
    expect(t.unassigned).toBe(500n);
    expect(t.assigned).toBe(1000n);
    expect(t.reserved).toBe(400n);
    expect(t.free).toBe(600n);
  });
  it("an overcommitted fund shows a negative free amount instead of hiding it", () => {
    expect(orgTotals([inc("f", "100")], [exp("f", "solicitado", "250")], ["f"]).free).toBe(-150n);
  });
  it("sums several funds and works with no data", () => {
    expect(orgTotals([inc("a", "10"), inc("b", "20")], [exp("a", "pagado", "4")], ["a", "b"]).free).toBe(26n);
    expect(orgTotals([], [], [])).toEqual({ received: 0n, unassigned: 0n, assigned: 0n, paid: 0n, reserved: 0n, free: 0n });
  });
});

describe("counts and labels", () => {
  it("counts by status and open requests", () => {
    const c = countByStatus([{ status: "solicitado" }, { status: "solicitado" }, { status: "propuesto" }, { status: "pagado" }, { status: "weird" }]);
    expect(c).toMatchObject({ solicitado: 2, propuesto: 1, pagado: 1, aprobado: 0 });
    expect(openCount(c)).toBe(3);
  });
  it("every event type the database writes has a label", () => {
    for (const k of ["organization.created", "admin.claimed", "invite.accepted", "fund.created", "income.assigned", "receipt.attached", "proposal.registered", "payment.verified", "payment.verification_failed", "expense.declined"]) expect(EVENT_LABEL[k], k).toBeTruthy();
  });
});

describe("totals and counters do not depend on how many rows there are (more than 500)", () => {
  const N = 1200;
  const fund = "f1";
  const incomes = [{ fundId: fund, amountUnits: "10000000" }, { fundId: null, amountUnits: "5" }];
  // 1200 expenses: 400 paid, 300 approved, 300 requested, 200 rejected, each of 1 unit
  const statuses: ExpenseStatus[] = [...Array(400).fill("pagado"), ...Array(300).fill("aprobado"), ...Array(300).fill("solicitado"), ...Array(200).fill("rechazado")];
  const expenses = statuses.map((status) => ({ fundId: fund, status, amountUnits: "1" }));
  it("sums every row", () => {
    expect(expenses).toHaveLength(N);
    const t = orgTotals(incomes, expenses, [fund]);
    expect(t.paid).toBe(400n);
    expect(t.reserved).toBe(600n);
    expect(t.free).toBe(10000000n - 400n - 600n);
    expect(t.received).toBe(10000005n);
    expect(t.unassigned).toBe(5n);
  });
  it("a list cut at 500 rows would give different (wrong) figures", () => {
    const cut = orgTotals(incomes, expenses.slice(0, 500), [fund]);
    expect(cut.paid).toBe(400n);
    expect(cut.paid + cut.reserved).not.toBe(1000n);
    expect(cut.reserved).toBe(100n);
    expect(countByStatus(expenses)).toEqual({ solicitado: 300, propuesto: 0, aprobado: 300, pagado: 400, rechazado: 200 });
  });
});
