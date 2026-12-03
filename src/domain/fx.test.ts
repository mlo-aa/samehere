import { describe, expect, it } from "vitest";
import { convertUnits, isAssetCurrency, quoteFromErApi } from "./fx";

describe("fx", () => {
  it("converts units with a decimal rate, rounding half up", () => {
    expect(convertUnits(31_000_000_000n, "0.00195")).toBe(60_450_000n); // 3100 CRC (7 decimals) at 0.00195
    expect(convertUnits(10n, "0.25")).toBe(3n);
    expect(convertUnits(10n, "0,5")).toBe(5n);
    expect(convertUnits(10n, "0")).toBeNull();
    expect(convertUnits(10n, "abc")).toBeNull();
  });
  it("USD counts as the asset", () => {
    expect(isAssetCurrency("usd", "USDC")).toBe(true);
    expect(isAssetCurrency("USDC", "USDC")).toBe(true);
    expect(isAssetCurrency("CRC", "USDC")).toBe(false);
  });
  it("reads the public source and refuses anything odd", () => {
    const q = quoteFromErApi({ result: "success", time_last_update_utc: "Wed, 02 Dec 2026 00:02:31 +0000", rates: { CRC: 500 } }, "CRC");
    expect(q).toEqual({ from: "CRC", rate: "0.002", source: "open.er-api.com", date: "2026-12-02" });
    expect(quoteFromErApi({ result: "error" }, "CRC")).toBeNull();
    expect(quoteFromErApi({ result: "success", time_last_update_utc: "Wed, 02 Dec 2026 00:02:31 +0000", rates: {} }, "CRC")).toBeNull();
  });
});
