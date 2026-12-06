import { describe, expect, it } from "vitest";
import { MIN_BALANCE_STROOPS, STEP_TEXT, bytesToBase64, walletErrorText } from "./prepare";

describe("walletErrorText", () => {
  it("never shows a technical message", () => {
    for (const raw of ["TypeError: x is not a function at foo (bar.js:1:2)", "{\"code\":-32600}", "HostError: Error(Contract, #3)", ""]) {
      expect(walletErrorText(new Error(raw))).toBe("We could not prepare your wallet. Try again.");
    }
  });
  it("says something useful for the common cases", () => {
    expect(walletErrorText(new Error("NotAllowedError: The operation was cancelled"))).toMatch(/cancelled/);
    expect(walletErrorText(new Error("faucet"))).toMatch(/faucet/);
    expect(walletErrorText(new Error("Failed to fetch"))).toMatch(/network/);
  });
});

describe("preparing", () => {
  it("opens with the sentence people asked for", () => expect(STEP_TEXT.connect).toBe("Preparing your wallet…"));
  it("asks the faucet below 2 XLM", () => expect(MIN_BALANCE_STROOPS).toBe(20_000_000n));
  it("encodes signatures as base64", () => expect(bytesToBase64(Uint8Array.from([0, 255, 16]))).toBe(Buffer.from([0, 255, 16]).toString("base64")));
});
