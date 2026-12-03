import { describe, expect, it } from "vitest";
import { getChainReader, getChainSigner } from "./registry";

describe("adapter registry", () => {
  const cfg = { solana: { rpcUrl: "https://api.devnet.solana.com", cluster: "devnet" as const } };
  it("returns the adapter that matches `chain`", () => {
    expect(getChainReader("solana", cfg).chain).toBe("solana");
    expect(getChainSigner("solana", cfg).chain).toBe("solana");
    expect(getChainReader("stellar").chain).toBe("stellar");
    expect(getChainSigner("stellar").chain).toBe("stellar");
  });
  it("needs a Solana RPC url", () => {
    expect(() => getChainReader("solana")).toThrow(/RPC/);
    expect(() => getChainSigner("solana", { solana: { rpcUrl: "" } })).toThrow(/RPC/);
  });
  it("rejects unknown chains", () => {
    expect(() => getChainReader("nope" as never)).toThrow(/Unknown chain/);
    expect(() => getChainSigner("nope" as never)).toThrow(/Unknown chain/);
  });
  it("the Stellar adapter is real: it validates G and C addresses and builds testnet explorer links", () => {
    const r = getChainReader("stellar");
    expect(r.validateAddress("GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5")).toBe(true);
    expect(r.validateAddress("CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA")).toBe(true);
    expect(r.validateAddress("not an address")).toBe(false);
    expect(r.validateAddress("7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU")).toBe(false); // a Solana address
    expect(r.explorerUrl("tx", "abc")).toBe("https://stellar.expert/explorer/testnet/tx/abc");
    expect(r.explorerUrl("address", "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA")).toContain("/contract/");
    expect(r.explorerUrl("address", "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5")).toContain("/account/");
  });
});
