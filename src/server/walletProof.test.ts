import { describe, expect, it } from "vitest";
import { FakeOnchainAdapter } from "@/chain/testing/fakeOnchain";
import { FakeWallet } from "@/chain/testing/common";
import { MemoryNonceStore, WalletProofError, buildProofMessage, issueWalletChallenge, supabaseNonceStore, verifyWalletOwnership, type ProofPurpose } from "./walletProof";

const DOMAIN = "samehere.test";
const USER = "user-1";
const PURPOSE: ProofPurpose = "register-organization";
const asset = { code: "USDC", id: "FakeMint1111", decimals: 6 };
const b64 = (u: Uint8Array) => Buffer.from(u).toString("base64");

async function setup() {
  let t = new Date("2026-01-01T00:00:00Z");
  const clock = { now: () => t, advance: (s: number) => { t = new Date(t.getTime() + s * 1000); } };
  const reader = new FakeOnchainAdapter();
  const store = new MemoryNonceStore(clock.now);
  const wallets = [new FakeWallet("Member0Addr1"), new FakeWallet("Member1Addr1"), new FakeWallet("Member2Addr1")];
  // All three wallets are members of the multisig on the chain.
  const treasury = await reader.createTreasury({ members: wallets.map((w) => w.address), threshold: 2, asset }, wallets[0]);
  const challenge = (wallet = wallets[0], userId = USER, purpose = PURPOSE) => issueWalletChallenge(reader, store, { domain: DOMAIN, userId, wallet: wallet.address, purpose });
  const verify = (o: { wallet: FakeWallet; nonce: string; signature: string; userId?: string; purpose?: ProofPurpose; domain?: string }) =>
    verifyWalletOwnership(reader, store, { domain: o.domain ?? DOMAIN, userId: o.userId ?? USER, wallet: o.wallet.address, purpose: o.purpose ?? PURPOSE, nonce: o.nonce, signature: o.signature });
  const sign = async (w: FakeWallet, message: string) => b64(await w.signMessage(new TextEncoder().encode(message)));
  return { clock, reader, store, wallets, treasury, challenge, verify, sign };
}
const code = (p: Promise<unknown>) => p.then(() => "ok", (e) => (e instanceof WalletProofError ? e.code : `other:${(e as Error).message}`));

describe("the message the wallet signs", () => {
  it("binds domain, wallet, nonce, purpose and validity window", async () => {
    const { challenge, wallets } = await setup();
    const c = await challenge();
    for (const part of [`Domain: ${DOMAIN}`, `Wallet: ${wallets[0].address}`, `Nonce: ${c.nonce}`, `Purpose: ${PURPOSE}`, "Issued at: 2026-01-01T00:00:00.000Z", "Expires at: 2026-01-01T00:05:00.000Z"]) {
      expect(c.message).toContain(part);
    }
    expect(c.message).toContain("does not move any funds");
  });
  it("differs when any bound field differs", () => {
    const base = { domain: DOMAIN, wallet: "W", purpose: PURPOSE as ProofPurpose, nonce: "n", issuedAt: new Date(0), expiresAt: new Date(1000) };
    const m = buildProofMessage(base);
    for (const alt of [{ domain: "evil.test" }, { wallet: "W2" }, { nonce: "n2" }, { purpose: "claim-admin" as const }, { expiresAt: new Date(2000) }]) {
      expect(buildProofMessage({ ...base, ...alt })).not.toBe(m);
    }
  });
});

describe("verifyWalletOwnership", () => {
  it("accepts a fresh nonce signed by the wallet that owns the address", async () => {
    const { challenge, verify, sign, wallets } = await setup();
    const c = await challenge();
    expect(await code(verify({ wallet: wallets[0], nonce: c.nonce, signature: await sign(wallets[0], c.message) }))).toBe("ok");
  });

  it("FAILS when the nonce is reused", async () => {
    const { challenge, verify, sign, wallets } = await setup();
    const c = await challenge();
    const signature = await sign(wallets[0], c.message);
    expect(await code(verify({ wallet: wallets[0], nonce: c.nonce, signature }))).toBe("ok");
    expect(await code(verify({ wallet: wallets[0], nonce: c.nonce, signature }))).toBe("nonce_invalid");
  });

  it("FAILS when the nonce has expired", async () => {
    const { challenge, verify, sign, wallets, clock } = await setup();
    const c = await challenge();
    const signature = await sign(wallets[0], c.message);
    clock.advance(301);
    expect(await code(verify({ wallet: wallets[0], nonce: c.nonce, signature }))).toBe("nonce_invalid");
  });

  it("works right up to the expiry boundary", async () => {
    const { challenge, verify, sign, wallets, clock } = await setup();
    const c = await challenge();
    clock.advance(299);
    expect(await code(verify({ wallet: wallets[0], nonce: c.nonce, signature: await sign(wallets[0], c.message) }))).toBe("ok");
  });

  it("FAILS when the signature is from another wallet", async () => {
    const { challenge, verify, sign, wallets } = await setup();
    const c = await challenge(wallets[0]);
    expect(await code(verify({ wallet: wallets[0], nonce: c.nonce, signature: await sign(wallets[1], c.message) }))).toBe("bad_signature");
  });

  it("FAILS for a wallet that IS in the multisig but did not sign (the claim alone proves nothing)", async () => {
    const { challenge, verify, wallets, reader, treasury } = await setup();
    // The attacker is a different user that knows wallets[1] is a member and claims it, signing with a key they own.
    const attacker = new FakeWallet("AttackerKey01");
    const c = await challenge(wallets[1], "attacker-user");
    expect((await reader.getTreasuryConfig(treasury.multisigRef)).members).toContain(wallets[1].address);
    const forged = b64(await attacker.signMessage(new TextEncoder().encode(c.message)));
    expect(await code(verify({ wallet: wallets[1], nonce: c.nonce, signature: forged, userId: "attacker-user" }))).toBe("bad_signature");
    expect(await code(verify({ wallet: wallets[1], nonce: c.nonce, signature: "", userId: "attacker-user" }))).toBe("invalid_input");
  });

  it("FAILS when the wallet signed a different message (tampered domain, or no message at all)", async () => {
    const { challenge, verify, sign, wallets } = await setup();
    const c = await challenge();
    const phishing = c.message.replace(`Domain: ${DOMAIN}`, "Domain: evil.test");
    expect(await code(verify({ wallet: wallets[0], nonce: c.nonce, signature: await sign(wallets[0], phishing) }))).toBe("bad_signature");
    const c2 = await challenge();
    expect(await code(verify({ wallet: wallets[0], nonce: c2.nonce, signature: await sign(wallets[0], "hello") }))).toBe("bad_signature");
  });

  it("FAILS when it is verified for another domain than the one that was signed", async () => {
    const { challenge, verify, sign, wallets } = await setup();
    const c = await challenge();
    expect(await code(verify({ wallet: wallets[0], nonce: c.nonce, signature: await sign(wallets[0], c.message), domain: "evil.test" }))).toBe("bad_signature");
  });

  it("FAILS when the nonce belongs to another user, wallet or purpose, or was never issued", async () => {
    const { challenge, verify, sign, wallets } = await setup();
    const c = await challenge(wallets[0], USER);
    const signature = await sign(wallets[0], c.message);
    expect(await code(verify({ wallet: wallets[0], nonce: c.nonce, signature, userId: "someone-else" }))).toBe("nonce_invalid");
    expect(await code(verify({ wallet: wallets[1], nonce: c.nonce, signature }))).toBe("nonce_invalid");
    expect(await code(verify({ wallet: wallets[0], nonce: c.nonce, signature, purpose: "claim-admin" }))).toBe("nonce_invalid");
    expect(await code(verify({ wallet: wallets[0], nonce: "made-up", signature }))).toBe("nonce_invalid");
    expect(await code(verify({ wallet: wallets[0], nonce: c.nonce, signature }))).toBe("ok");
  });

  it("a bad signature burns the nonce: it cannot be retried", async () => {
    const { challenge, verify, sign, wallets } = await setup();
    const c = await challenge();
    expect(await code(verify({ wallet: wallets[0], nonce: c.nonce, signature: await sign(wallets[1], c.message) }))).toBe("bad_signature");
    expect(await code(verify({ wallet: wallets[0], nonce: c.nonce, signature: await sign(wallets[0], c.message) }))).toBe("nonce_invalid");
  });

  it("only one of several concurrent submissions of the same proof succeeds", async () => {
    const { challenge, verify, sign, wallets } = await setup();
    const c = await challenge();
    const signature = await sign(wallets[0], c.message);
    const results = await Promise.all([1, 2, 3, 4].map(() => code(verify({ wallet: wallets[0], nonce: c.nonce, signature }))));
    expect(results.filter((r) => r === "ok")).toHaveLength(1);
  });

  it("rejects an invalid wallet address before touching the store", async () => {
    const { reader, store } = await setup();
    await expect(issueWalletChallenge(reader, store, { domain: DOMAIN, userId: USER, wallet: "!!", purpose: PURPOSE })).rejects.toMatchObject({ code: "invalid_input" });
  });
});

describe("supabaseNonceStore", () => {
  it("maps the service-role functions and treats an empty result as 'not consumable'", async () => {
    const calls: { fn: string; args: Record<string, unknown> }[] = [];
    const rows: Record<string, unknown> = {
      issue_wallet_nonce: [{ nonce: "abc", issued_at: "2026-01-01T00:00:00Z", expires_at: "2026-01-01T00:05:00Z" }],
      consume_wallet_nonce: [],
    };
    const store = supabaseNonceStore({ rpc: async (fn, args) => { calls.push({ fn, args }); return { data: rows[fn], error: null }; } });
    const c = await store.issue({ userId: "u", wallet: "w", purpose: "claim-admin" });
    expect(c.nonce).toBe("abc");
    expect(c.expiresAt.toISOString()).toBe("2026-01-01T00:05:00.000Z");
    expect(await store.consume({ userId: "u", wallet: "w", purpose: "claim-admin", nonce: "abc" })).toBeNull();
    expect(calls.map((x) => x.fn)).toEqual(["issue_wallet_nonce", "consume_wallet_nonce"]);
    expect(calls[0].args).toMatchObject({ _user: "u", _wallet: "w", _purpose: "claim-admin", _ttl_seconds: 300 });
  });
  it("surfaces database errors instead of treating them as a valid proof", async () => {
    const store = supabaseNonceStore({ rpc: async () => ({ data: null, error: { message: "boom" } }) });
    await expect(store.consume({ userId: "u", wallet: "w", purpose: "claim-admin", nonce: "n" })).rejects.toThrow("boom");
    await expect(store.issue({ userId: "u", wallet: "w", purpose: "claim-admin" })).rejects.toThrow();
  });
});
