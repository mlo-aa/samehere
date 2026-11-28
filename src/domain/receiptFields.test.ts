import { describe, expect, it } from "vitest";
import { compareAmounts, isDateNotFuture, receiptFieldsSchema } from "./receiptFields";

const ok = { provider: "Venue SA", amountUnits: "1000000000", currency: "usdc", date: "2026-03-01", category: "venue" };
describe("manual receipt fields", () => {
  it("accepts a complete receipt and normalizes the currency", () => {
    const r = receiptFieldsSchema.parse(ok);
    expect(r).toMatchObject({ provider: "Venue SA", amountUnits: "1000000000", currency: "USDC", category: "venue" });
  });
  it("rejects each missing or invalid field", () => {
    for (const bad of [
      { ...ok, provider: "  " }, { ...ok, amountUnits: "0" }, { ...ok, amountUnits: "-5" }, { ...ok, amountUnits: "1.5" }, { ...ok, amountUnits: "" },
      { ...ok, currency: "" }, { ...ok, currency: "dollars!" }, { ...ok, date: "2026-02-30" }, { ...ok, date: "01/03/2026" }, { ...ok, category: "yachts" },
    ]) expect(receiptFieldsSchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
  });
  it("dates in the future are refused (one day of slack for time zones)", () => {
    const now = new Date("2026-03-10T12:00:00Z");
    expect(isDateNotFuture("2026-03-10", now)).toBe(true);
    expect(isDateNotFuture("2026-03-11", now)).toBe(true);
    expect(isDateNotFuture("2026-03-12", now)).toBe(false);
  });
  it("flags a difference between what was requested and what the receipt says, exactly", () => {
    expect(compareAmounts("1000", "1000").matches).toBe(true);
    expect(compareAmounts("1000", "999")).toMatchObject({ matches: false, differenceUnits: "1" });
    expect(compareAmounts("999", "1000")).toMatchObject({ matches: false, differenceUnits: "-1" });
  });
});
