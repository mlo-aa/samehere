import { describe, expect, it } from "vitest";
import { chartWeeks, csvCell, inRange, parseRange, rangeStart, sumUnits, toCsv, weekStartUtc, weeklyGrowth } from "./metrics";
import { isAdminPath, isMetricsUser, parseAllowedEmails } from "./metricsAccess";

const now = new Date("2026-12-09T12:00:00Z"); // a Wednesday

describe("metrics access rules", () => {
  it("parses the allow-list: trimmed, lowercase, no blanks", () => {
    expect([...parseAllowedEmails(" A@x.com, ,b@Y.com ,")]).toEqual(["a@x.com", "b@y.com"]);
    expect(parseAllowedEmails(undefined).size).toBe(0);
    expect(parseAllowedEmails("").size).toBe(0);
  });
  it("only a confirmed email on the list passes", () => {
    const list = parseAllowedEmails("boss@x.com");
    expect(isMetricsUser({ email: "Boss@X.com", email_confirmed_at: "2026-01-01" }, list)).toBe(true);
    expect(isMetricsUser({ email: "boss@x.com", email_confirmed_at: null }, list)).toBe(false);
    expect(isMetricsUser({ email: "other@x.com", email_confirmed_at: "2026-01-01" }, list)).toBe(false);
    expect(isMetricsUser({ email: "boss@x.com.evil.io", email_confirmed_at: "2026-01-01" }, list)).toBe(false);
    expect(isMetricsUser(null, list)).toBe(false);
    expect(isMetricsUser({ email: "boss@x.com", email_confirmed_at: "2026-01-01" }, new Set())).toBe(false);
  });
  it("knows the private paths", () => {
    expect(["/admin", "/admin/metrics", "/admin/metrics/export"].every(isAdminPath)).toBe(true);
    expect(["/administrator", "/app/admin-invite", "/"].some(isAdminPath)).toBe(false);
  });
});

describe("ranges", () => {
  it("parses with 30d as the default", () => {
    expect(["7d", "30d", "all", "x", undefined].map(parseRange)).toEqual(["7d", "30d", "all", "30d", "30d"]);
  });
  it("starts 7 or 30 days back, or never for all", () => {
    expect(rangeStart("7d", now)?.toISOString()).toBe("2026-12-02T12:00:00.000Z");
    expect(rangeStart("30d", now)?.toISOString()).toBe("2026-11-09T12:00:00.000Z");
    expect(rangeStart("all", now)).toBeNull();
  });
  it("inRange ignores missing, broken and future dates", () => {
    const s = rangeStart("7d", now);
    expect(inRange("2026-12-05T00:00:00Z", s, now)).toBe(true);
    expect(inRange("2026-11-01T00:00:00Z", s, now)).toBe(false);
    expect(inRange("2026-11-01T00:00:00Z", null, now)).toBe(true);
    expect(inRange(null, null, now)).toBe(false);
    expect(inRange("nope", null, now)).toBe(false);
    expect(inRange("2027-01-01T00:00:00Z", null, now)).toBe(false);
  });
});

describe("weekly growth", () => {
  it("weeks start on Monday (UTC)", () => { expect(new Date(weekStartUtc(now.getTime())).toISOString()).toBe("2026-12-07T00:00:00.000Z"); });
  it("adds per week and the total always ends at the real total", () => {
    const dates = ["2026-10-01T00:00:00Z", "2026-11-30T10:00:00Z", "2026-12-01T10:00:00Z", "2026-12-08T10:00:00Z", null, "2027-02-01T00:00:00Z"];
    const g = weeklyGrowth(dates, now, 3);
    expect(g.map((p) => p.week)).toEqual(["2026-11-23", "2026-11-30", "2026-12-07"]);
    expect(g.map((p) => p.added)).toEqual([0, 2, 1]);
    expect(g.map((p) => p.total)).toEqual([1, 3, 4]); // the October one is in the starting total; the future and the null are not counted
  });
  it("chart length follows the range, between 4 and 26 weeks", () => {
    expect(chartWeeks("7d", null, now)).toBe(4);
    expect(chartWeeks("30d", null, now)).toBe(8);
    expect(chartWeeks("all", "2026-12-01T00:00:00Z", now)).toBe(4);
    expect(chartWeeks("all", "2026-06-01T00:00:00Z", now)).toBe(26);
    expect(chartWeeks("all", "2026-10-26T00:00:00Z", now)).toBe(7);
  });
});

describe("amounts and csv", () => {
  it("sums integers as bigint and skips junk", () => { expect(sumUnits(["10000000", "5", "x", "-3"])).toBe(10000005n); });
  it("quotes and defuses formulas", () => {
    expect(csvCell('a,"b"')).toBe('"a,""b"""');
    expect(csvCell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(csvCell("@sum")).toBe("'@sum");
    expect(csvCell(-5)).toBe("-5");
    expect(csvCell(null)).toBe("");
    expect(toCsv([["a", 1], ["b", null]])).toBe("a,1\r\nb,\r\n");
  });
});
