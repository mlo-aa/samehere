import { describe, expect, it } from "vitest";
import { isValidPayoutAddress } from "./payoutAddress";

const G = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
const SOL = "11111111111111111111111111111111";

describe("payout address by network", () => {
  it("accepts a Stellar G address on Stellar and rejects it on Solana", async () => {
    expect(await isValidPayoutAddress("stellar", G)).toBe(true);
    expect(await isValidPayoutAddress("solana", G)).toBe(false);
  });
  it("accepts a Solana address on Solana and rejects it on Stellar", async () => {
    expect(await isValidPayoutAddress("solana", SOL)).toBe(true);
    expect(await isValidPayoutAddress("stellar", SOL)).toBe(false);
  });
  it("rejects a G address with a broken checksum, and empty text", async () => {
    expect(await isValidPayoutAddress("stellar", `${G.slice(0, -1)}B`)).toBe(false);
    expect(await isValidPayoutAddress("stellar", "")).toBe(false);
  });
});
