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
  it("asks the faucet below 5 XLM", () => expect(MIN_BALANCE_STROOPS).toBe(50_000_000n));
  it("encodes signatures as base64", () => expect(bytesToBase64(Uint8Array.from([0, 255, 16]))).toBe(Buffer.from([0, 255, 16]).toString("base64")));
});

import { hasUsdcTrustline, paymentErrorText, USDC_TRUSTLINE } from "./prepare";
describe("usdc trustline", () => {
  const f = (status: number, balances: unknown[] = []) => (async () => ({ ok: status < 400, status, json: async () => ({ balances }) })) as unknown as typeof fetch;
  it("detects the Circle USDC trustline", async () => {
    expect(await hasUsdcTrustline("G1", f(200, [{ asset_code: "USDC", asset_issuer: USDC_TRUSTLINE.issuer }]))).toBe(true);
    expect(await hasUsdcTrustline("G1", f(200, [{ asset_code: "USDC", asset_issuer: "GOTHER" }]))).toBe(false);
    expect(await hasUsdcTrustline("G1", f(404))).toBe(false);
    await expect(hasUsdcTrustline("G1", f(503))).rejects.toThrow();
  });
  it("explains Error(Contract, #13)", () => {
    expect(paymentErrorText("HostError: Error(Contract, #13)")).toMatch(/no USDC trustline/);
    expect(paymentErrorText("boom")).toBeNull();
  });
});

describe("device not authorized", () => {
  it("is explained, not generic", () => {
    expect(walletErrorText(new Error("This device is not authorized yet. Add a passkey on a device that is, then sign in here again."))).toMatch(/not authorized for your wallet/);
  });
});
