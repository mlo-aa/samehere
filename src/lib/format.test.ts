import { describe, expect, it } from "vitest";
import { formatUtc } from "./format";

describe("formatUtc", () => {
  it("is the same text whatever the machine's locale or time zone", () => {
    expect(formatUtc("2026-02-02T15:44:01Z")).toBe("Feb 2, 2026, 3:44 PM UTC");
    expect(formatUtc(new Date("2026-12-31T23:59:59Z"))).toBe("Dec 31, 2026, 11:59 PM UTC");
    expect(formatUtc("2026-02-02T15:44:01+05:00")).toBe("Feb 2, 2026, 10:44 AM UTC");
  });
  it("does not throw on a bad value", () => expect(formatUtc("nope")).toBe("unknown time"));
});
