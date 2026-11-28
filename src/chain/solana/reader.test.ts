// Offline unit tests for the Solana reader (no network).
import { Connection, Keypair } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import { SolanaReader } from "./reader";

const reader = (cluster?: "devnet" | "mainnet-beta") => new SolanaReader(new Connection("http://localhost:1"), cluster);

describe("SolanaReader (offline)", () => {
  it("validates base58 public keys", () => {
    const r = reader();
    expect(r.validateAddress(Keypair.generate().publicKey.toBase58())).toBe(true);
    for (const bad of ["", "abc", "0".repeat(44), "not-base58!!", " "]) expect(r.validateAddress(bad)).toBe(false);
  });
  it("builds devnet and mainnet explorer links", () => {
    expect(reader("devnet").explorerUrl("tx", "SIG")).toBe("https://explorer.solana.com/tx/SIG?cluster=devnet");
    expect(reader("mainnet-beta").explorerUrl("address", "ADDR")).toBe("https://explorer.solana.com/address/ADDR");
  });
  it("verifyPayment never throws: an unreachable RPC gives ok:false", async () => {
    const k = Keypair.generate().publicKey.toBase58();
    const t = { chain: "solana" as const, multisigRef: k, treasuryAddress: k, asset: { code: "USDC", id: k, decimals: 6 }, threshold: 2, members: [k] };
    const v = await reader().verifyPayment(t, { to: k, amountUnits: "1" }, "sig");
    expect(v.ok).toBe(false);
    expect(v.reason).toMatch(/verification error/);
  }, 20_000);
});
