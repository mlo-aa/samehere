import { describe, expect, it } from "vitest";
import { EXPENSE_STATUSES, InvalidTransitionError, canTransition, isOpen, transitionExpense, type Actor, type ExpenseStatus } from "./expense";

const ACTORS: Actor[] = ["requester", "admin", "verifier"];
const VALID: [ExpenseStatus, ExpenseStatus][] = [
  ["solicitado", "propuesto"], ["propuesto", "aprobado"], ["aprobado", "pagado"],
  ["solicitado", "rechazado"], ["propuesto", "rechazado"], ["aprobado", "rechazado"],
];

describe("expense state machine", () => {
  it("allows exactly the documented transitions", () => {
    for (const from of EXPENSE_STATUSES) {
      for (const to of EXPENSE_STATUSES) {
        const expected = VALID.some(([f, t]) => f === from && t === to);
        expect(canTransition(from, to), `${from}->${to}`).toBe(expected);
      }
    }
  });
  it("every invalid transition throws for every actor", () => {
    for (const from of EXPENSE_STATUSES) for (const to of EXPENSE_STATUSES) {
      if (VALID.some(([f, t]) => f === from && t === to)) continue;
      for (const actor of ACTORS) {
        expect(() => transitionExpense(from, to, actor), `${from}->${to} by ${actor}`).toThrow(InvalidTransitionError);
      }
    }
  });
  it("only the verifier can reach pagado", () => {
    expect(() => transitionExpense("aprobado", "pagado", "admin")).toThrow(/verifier/);
    expect(() => transitionExpense("aprobado", "pagado", "requester")).toThrow(/verifier/);
    expect(transitionExpense("aprobado", "pagado", "verifier")).toBe("pagado");
  });
  it("cannot skip steps to pagado", () => {
    for (const from of ["solicitado", "propuesto"] as const) {
      expect(() => transitionExpense(from, "pagado", "verifier")).toThrow(InvalidTransitionError);
    }
  });
  it("pagado and rechazado are terminal", () => {
    for (const to of EXPENSE_STATUSES) {
      expect(canTransition("pagado", to)).toBe(false);
      expect(canTransition("rechazado", to)).toBe(false);
    }
  });
  it("rejection is possible from any open state", () => {
    for (const from of ["solicitado", "propuesto", "aprobado"] as const) {
      expect(transitionExpense(from, "rechazado", "admin")).toBe("rechazado");
    }
  });
  it("rejects unknown statuses", () => {
    expect(() => transitionExpense("nope" as ExpenseStatus, "propuesto", "admin")).toThrow(InvalidTransitionError);
  });
  it("open = solicitado | propuesto | aprobado", () => {
    expect(EXPENSE_STATUSES.filter(isOpen)).toEqual(["solicitado", "propuesto", "aprobado"]);
  });
});
