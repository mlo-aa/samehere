import { describe, expect, it } from "vitest";
import { WALLET_IS_MEMBER_TEXT, WALLET_MISMATCH_TEXT, MIN_BALANCE_STROOPS, STEP_TEXT, USDC_TRUSTLINE, bytesToBase64, hasUsdcTrustline, nativeBalanceStroops, paymentErrorText, walletErrorText } from "./prepare";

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

describe("walletErrorText: a linked-wallet problem is never reported as a faucet problem", () => {
  it("has its own sentence for wallet_mismatch and for a wallet that is already on a shared account", () => {
    expect(walletErrorText(new Error("wallet_mismatch"))).toBe(WALLET_MISMATCH_TEXT);
    expect(walletErrorText(Object.assign(new Error("x"), { code: "wallet_mismatch" }))).toBe(WALLET_MISMATCH_TEXT);
    expect(walletErrorText(Object.assign(new Error("anything"), { code: "wallet_is_member" }))).toBe(WALLET_IS_MEMBER_TEXT);
    expect(walletErrorText(new Error("faucet"))).toMatch(/faucet/);
  });
});

describe("preparing", () => {
  it("opens with the sentence people asked for", () => expect(STEP_TEXT.connect).toBe("Preparing your wallet…"));
  it("asks the funder below 5 XLM", () => expect(MIN_BALANCE_STROOPS).toBe(50_000_000n));
  it("encodes signatures as base64", () => expect(bytesToBase64(Uint8Array.from([0, 255, 16]))).toBe(Buffer.from([0, 255, 16]).toString("base64")));
});

const f = (status: number, balances: unknown[] = []) => (async () => ({ ok: status < 400, status, json: async () => ({ balances }) })) as unknown as typeof fetch;
describe("usdc trustline", () => {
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

describe("nativeBalanceStroops", () => {
  it("reads the XLM balance in stroops, 0 for an account that does not exist yet, and throws when Horizon cannot answer", async () => {
    expect(await nativeBalanceStroops("G1", f(200, [{ asset_type: "native", balance: "12.3456789" }]))).toBe(123_456_789n);
    expect(await nativeBalanceStroops("G1", f(200, [{ asset_type: "native", balance: "5" }]))).toBe(50_000_000n);
    expect(await nativeBalanceStroops("G1", f(200, [{ asset_type: "native", balance: "0.0000001" }]))).toBe(1n);
    expect(await nativeBalanceStroops("G1", f(200, []))).toBe(0n);
    expect(await nativeBalanceStroops("G1", f(404))).toBe(0n);
    await expect(nativeBalanceStroops("G1", f(503))).rejects.toThrow();
  });
});
