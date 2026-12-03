import { describe, expect, it } from "vitest";
import { amountError, validateExpenseForm } from "./expenseForm";

const ok = { concept: "Venue", amount: "10", rAmount: "10", provider: "Salón", currency: "USDC", date: "2026-01-02", fundId: "f", category: "Venue" };
const today = new Date("2026-06-01T12:00:00Z");

describe("expense form validation (as you type)", () => {
  it("a complete form has no errors", () => { expect(validateExpenseForm(ok, 7, today)).toEqual({}); });
  it("amounts: empty, malformed, zero and too many decimals each say what is wrong", () => {
    expect(amountError("", 7)?.msg).toBe("Enter an amount");
    expect(amountError("1,5", 7)?.msg).toBe("Use numbers like 1000 or 1000.50");
    expect(amountError("0", 7)?.msg).toBe("Amount must be greater than zero");
    expect(amountError("1.12345678", 7)).toEqual({ msg: "Too many decimals (max {n})", vars: { n: 7 } });
    expect(amountError("1000.5", 7)).toBeNull();
  });
  it("flags each empty field, a bad currency code and a future date", () => {
    const e = validateExpenseForm({ ...ok, concept: " ", provider: "", currency: "C", date: "2026-07-01", fundId: "", category: "" }, 7, today);
    expect(Object.keys(e).sort()).toEqual(["category", "concept", "currency", "date", "fundId", "provider"]);
    expect(e.date?.msg).toBe("The receipt date is in the future");
  });
});
