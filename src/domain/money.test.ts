import { describe, expect, it } from "vitest";
import { formatUnits, parseDecimalToUnits, parseUnits, sumUnits, toUnits } from "./money";

describe("money", () => {
  it("parses integers as text and rejects everything else", () => {
    expect(parseUnits("0")).toBe(0n);
    expect(parseUnits("1000000000")).toBe(1000000000n);
    for (const bad of ["", "-1", "1.5", "1e3", " 1", "1 ", "abc", "0x10"]) {
      expect(() => parseUnits(bad)).toThrow();
    }
    // @ts-expect-error not a string on purpose
    expect(() => parseUnits(5)).toThrow();
  });
  it("is exact beyond Number.MAX_SAFE_INTEGER", () => {
    const big = "90071992547409930000000001";
    expect(toUnits(parseUnits(big) + 1n)).toBe("90071992547409930000000002");
    expect(sumUnits([big, "1"]).toString()).toBe("90071992547409930000000002");
  });
  it("toUnits rejects negatives", () => expect(() => toUnits(-1n)).toThrow());
  it("formats for display", () => {
    expect(formatUnits("1000000000", 6)).toBe("1000");
    expect(formatUnits(1500000n, 6)).toBe("1.5");
    expect(formatUnits(1n, 6)).toBe("0.000001");
    expect(formatUnits(-1n, 6)).toBe("-0.000001");
    expect(formatUnits(0n, 6)).toBe("0");
  });
  it("formats negative derived figures given as text (free money can be below zero)", () => {
    expect(formatUnits("-1000000000", 6)).toBe("-1000");
    expect(formatUnits("-1", 6)).toBe("-0.000001");
    expect(formatUnits("-0", 6)).toBe("0");
    for (const bad of ["", "1.5", "--1", "1-", "abc", " 1"]) expect(() => formatUnits(bad, 6)).toThrow();
    expect(() => parseUnits("-1")).toThrow(); // stored amounts are still never negative
  });
  it("parses typed decimals without floats", () => {
    expect(parseDecimalToUnits("1000", 6)).toBe(1000000000n);
    expect(parseDecimalToUnits("0.1", 6)).toBe(100000n);
    expect(parseDecimalToUnits("1000.000001", 6)).toBe(1000000001n);
    expect(() => parseDecimalToUnits("1.0000001", 6)).toThrow();
    expect(() => parseDecimalToUnits("-1", 6)).toThrow();
    expect(() => parseDecimalToUnits("", 6)).toThrow();
  });
});
