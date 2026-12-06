import { prefixedMessageBytes } from "@cavos/kit";
import { Keypair } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { MemoryNonceStore, buildProofMessage, issueWalletChallenge, verifyWalletOwnership } from "@/server/walletProof";
import { cavosMessageBytes, cavosProofReader, isSignerOf, type Fetcher } from "./cavosProof";

const control = Keypair.random();
const wallet = Keypair.random().publicKey(); // the Cavos G account: its own key is switched off, the control key signs for it
const horizon = (signers: { key: string; weight: number }[], status = 200): Fetcher => async () => ({ ok: status >= 200 && status < 300, status, json: async () => ({ signers }) });
const sign = (message: Uint8Array, kp = control) => kp.sign(Buffer.from(cavosMessageBytes(message)));

describe("Cavos message bytes", () => {
  it("are exactly what the Cavos kit signs (prefix + byte length + newline + message)", () => {
    for (const text of ["hola", "ñandú ✓", "x".repeat(300), ""]) {
      const bytes = new TextEncoder().encode(text);
      expect(Buffer.from(cavosMessageBytes(bytes)).equals(Buffer.from(prefixedMessageBytes(bytes)))).toBe(true);
    }
  });
});

describe("isSignerOf", () => {
  it("is true only for a signer with weight", async () => {
    expect(await isSignerOf(wallet, control.publicKey(), horizon([{ key: control.publicKey(), weight: 1 }]))).toBe(true);
    expect(await isSignerOf(wallet, control.publicKey(), horizon([{ key: control.publicKey(), weight: 0 }]))).toBe(false);
    expect(await isSignerOf(wallet, control.publicKey(), horizon([{ key: Keypair.random().publicKey(), weight: 1 }]))).toBe(false);
  });
  it("is false for an account that does not exist and throws when Horizon is down", async () => {
    expect(await isSignerOf(wallet, control.publicKey(), horizon([], 404))).toBe(false);
    await expect(isSignerOf(wallet, control.publicKey(), horizon([], 503))).rejects.toThrow();
  });
});

describe("cavosProofReader", () => {
  const msg = new TextEncoder().encode("prove it");
  const ok = horizon([{ key: control.publicKey(), weight: 1 }]);
  it("accepts a valid signature by a key that is a signer of the wallet", async () => {
    expect(await cavosProofReader(control.publicKey(), ok).verifyMessageSignature(wallet, msg, sign(msg))).toBe(true);
  });
  it("rejects a signature made without the Cavos prefix (a plain ed25519 signature is not a Cavos proof)", async () => {
    expect(await cavosProofReader(control.publicKey(), ok).verifyMessageSignature(wallet, msg, control.sign(Buffer.from(msg)))).toBe(false);
  });
  it("rejects a signature by another key, a tampered message, and a key that is NOT a signer of the wallet", async () => {
    const r = cavosProofReader(control.publicKey(), ok);
    expect(await r.verifyMessageSignature(wallet, msg, sign(msg, Keypair.random()))).toBe(false);
    expect(await r.verifyMessageSignature(wallet, new TextEncoder().encode("other"), sign(msg))).toBe(false);
    const stranger = Keypair.random();
    expect(await cavosProofReader(stranger.publicKey(), ok).verifyMessageSignature(wallet, msg, sign(msg, stranger))).toBe(false);
  });
  it("never throws: garbage in, false out", async () => {
    expect(await cavosProofReader("nope", ok).verifyMessageSignature(wallet, msg, new Uint8Array(64))).toBe(false);
    expect(await cavosProofReader(control.publicKey(), horizon([], 500)).verifyMessageSignature(wallet, msg, sign(msg))).toBe(false);
    expect(await cavosProofReader(control.publicKey(), ok).verifyMessageSignature(wallet, msg, new Uint8Array(3))).toBe(false);
  });
});

describe("the whole link proof (challenge → Cavos signature → server check)", () => {
  const store = () => new MemoryNonceStore();
  const run = async (s: ReturnType<typeof store>, fetcher: Fetcher, tamper = false) => {
    const reader = cavosProofReader(control.publicKey(), fetcher);
    const ch = await issueWalletChallenge(reader, s, { domain: "samehere.test", userId: "u1", wallet, purpose: "link-wallet" });
    const text = tamper ? ch.message + " (changed)" : ch.message;
    const signature = Buffer.from(sign(new TextEncoder().encode(text))).toString("base64");
    return () => verifyWalletOwnership(reader, s, { domain: "samehere.test", userId: "u1", wallet, purpose: "link-wallet", nonce: ch.nonce, signature });
  };
  it("passes with a fresh challenge and burns it (a replay fails)", async () => {
    const verify = await run(store(), horizon([{ key: control.publicKey(), weight: 1 }]));
    await expect(verify()).resolves.toBeUndefined();
    await expect(verify()).rejects.toThrow(/unknown, expired or already used/);
  });
  it("fails when the signed text is not the server's text", async () => {
    const verify = await run(store(), horizon([{ key: control.publicKey(), weight: 1 }]), true);
    await expect(verify()).rejects.toThrow(/does not match/);
  });
  it("says what the signature is for, so nobody is tricked into signing something else", () => {
    const text = buildProofMessage({ domain: "samehere.test", wallet, purpose: "link-wallet", nonce: "n", issuedAt: new Date(0), expiresAt: new Date(1000) });
    expect(text).toMatch(/link this wallet to your samehere account/);
    expect(text).toMatch(/does not move any funds/);
  });
});
