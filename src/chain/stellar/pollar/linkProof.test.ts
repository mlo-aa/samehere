import { createHash } from "node:crypto";
import { Keypair } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { StellarReader } from "../reader";
import { MemoryNonceStore, issueWalletChallenge, verifyWalletOwnership, WalletProofError } from "@/server/walletProof";

// The link step: Pollar's wallet signs the server's challenge with SEP-53 and the server checks it against the G address itself.
const reader = new StellarReader({ rpcUrl: "https://soroban-testnet.stellar.org" } as never);
const sep53 = (kp: Keypair, message: string) => Buffer.from(kp.sign(createHash("sha256").update(Buffer.concat([Buffer.from("Stellar Signed Message:\n"), Buffer.from(message)])).digest())).toString("base64");

describe("linking a wallet with a SEP-53 signature", () => {
  it("accepts the wallet's own signature of the challenge, once", async () => {
    const kp = Keypair.random();
    const store = new MemoryNonceStore();
    const c = await issueWalletChallenge(reader, store, { domain: "samehere.test", userId: "u1", wallet: kp.publicKey(), purpose: "link-wallet" });
    const signature = sep53(kp, c.message);
    const input = { domain: "samehere.test", userId: "u1", wallet: kp.publicKey(), purpose: "link-wallet" as const, nonce: c.nonce, signature };
    await expect(verifyWalletOwnership(reader, store, input)).resolves.toBeUndefined();
    await expect(verifyWalletOwnership(reader, store, input)).rejects.toBeInstanceOf(WalletProofError); // the nonce is burnt
  });
  it("refuses a signature made by another key, and a challenge issued to another person", async () => {
    const kp = Keypair.random(), other = Keypair.random();
    const store = new MemoryNonceStore();
    const c = await issueWalletChallenge(reader, store, { domain: "samehere.test", userId: "u1", wallet: kp.publicKey(), purpose: "link-wallet" });
    await expect(verifyWalletOwnership(reader, store, { domain: "samehere.test", userId: "u1", wallet: kp.publicKey(), purpose: "link-wallet", nonce: c.nonce, signature: sep53(other, c.message) })).rejects.toMatchObject({ code: "bad_signature" });
    const c2 = await issueWalletChallenge(reader, store, { domain: "samehere.test", userId: "u1", wallet: kp.publicKey(), purpose: "link-wallet" });
    await expect(verifyWalletOwnership(reader, store, { domain: "samehere.test", userId: "u2", wallet: kp.publicKey(), purpose: "link-wallet", nonce: c2.nonce, signature: sep53(kp, c2.message) })).rejects.toMatchObject({ code: "nonce_invalid" });
  });
});
