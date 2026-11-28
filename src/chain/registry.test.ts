import { describe, expect, it } from "vitest";
import { getChainReader, getChainSigner } from "./registry";
import { NotImplementedError } from "./stellar";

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
  it("the Stellar skeleton throws NotImplemented from every method", async () => {
    const r = getChainReader("stellar") as unknown as Record<string, () => unknown>;
    const s = getChainSigner("stellar") as unknown as Record<string, () => unknown>;
    for (const m of ["getTreasuryConfig", "getTreasuryBalance", "listIncomingTransfers", "getProposalState", "getProposalDetails", "verifyPayment", "verifyMessageSignature", "validateAddress", "explorerUrl"]) {
      expect(() => r[m](), m).toThrow(NotImplementedError);
    }
    for (const m of ["createTreasury", "createPaymentProposal", "approve", "reject", "execute"]) {
      expect(() => s[m](), m).toThrow(/NotImplemented/);
    }
  });
});
