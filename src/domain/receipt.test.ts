import { describe, expect, it } from "vitest";
import { isSha256Hex, receiptSha256 } from "./receipt";

describe("receipt hash", () => {
  it("matches known SHA-256 vectors (hex, over bytes)", () => {
    expect(receiptSha256(new Uint8Array())).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    expect(receiptSha256(new TextEncoder().encode("abc"))).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
  it("changes with any byte", () => {
    expect(receiptSha256(Uint8Array.of(1, 2, 3))).not.toBe(receiptSha256(Uint8Array.of(1, 2, 4)));
  });
  it("validates the hex shape", () => {
    expect(isSha256Hex(receiptSha256(Uint8Array.of(1)))).toBe(true);
    expect(isSha256Hex("ABC")).toBe(false);
    expect(isSha256Hex("g".repeat(64))).toBe(false);
  });
});
