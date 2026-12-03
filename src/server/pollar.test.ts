import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { getPollarDirectory, pickSolanaWallet } = await import("./pollar");

const SOL = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
const SOL2 = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
const valid = (a: string) => a === SOL || a === SOL2;
const user = (over: Record<string, unknown> = {}) => ({
  id: "u1", email: "Ana@Example.com", providers: ["google"], wallets: [{ network: "stellar-testnet", public_key: "GAAAA" }, { network: "solana-devnet", public_key: SOL }], ...over,
});
const body = (...items: unknown[]) => ({ success: true, code: "SERVER_SDK_USERS_LIST", content: { items, total: items.length } });

describe("pickSolanaWallet", () => {
  it("returns the Solana wallet of the user whose email Pollar verified (case-insensitive)", () => {
    expect(pickSolanaWallet(body(user()), "ana@example.com", valid)).toEqual({ status: "found", wallet: SOL, userId: "u1" });
  });
  it("ignores users whose email Pollar did not verify (GitHub, external wallet)", () => {
    expect(pickSolanaWallet(body(user({ providers: ["github"] })), "ana@example.com", valid)).toEqual({ status: "not_found" });
    expect(pickSolanaWallet(body(user({ providers: ["wallet"] })), "ana@example.com", valid)).toEqual({ status: "not_found" });
  });
  it("several providers: only users whose providers ALL confirm a mailbox count, unless the response carries an explicit flag", () => {
    expect(pickSolanaWallet(body(user({ providers: ["google", "email"] })), "ana@example.com", valid).status).toBe("found");
    expect(pickSolanaWallet(body(user({ providers: ["google", "github"] })), "ana@example.com", valid)).toEqual({ status: "not_found" });
    expect(pickSolanaWallet(body(user({ providers: ["email", "wallet"] })), "ana@example.com", valid)).toEqual({ status: "not_found" });
    expect(pickSolanaWallet(body(user({ providers: [] })), "ana@example.com", valid)).toEqual({ status: "not_found" });
    // an explicit flag decides, both ways
    expect(pickSolanaWallet(body(user({ providers: ["google", "github"], email_verified: true })), "ana@example.com", valid).status).toBe("found");
    expect(pickSolanaWallet(body(user({ providers: ["google"], emailVerified: false })), "ana@example.com", valid)).toEqual({ status: "not_found" });
  });
  it("is an exact email match, not a search hit", () => {
    expect(pickSolanaWallet(body(user({ email: "ana@example.com.evil.io" }), user({ id: "u2", email: null })), "ana@example.com", valid)).toEqual({ status: "not_found" });
  });
  it("needs a valid Solana devnet wallet; mainnet and Stellar addresses never count", () => {
    expect(pickSolanaWallet(body(user({ wallets: [{ network: "solana-mainnet", public_key: SOL }] })), "ana@example.com", valid)).toEqual({ status: "not_found" });
    expect(pickSolanaWallet(body(user({ wallets: [{ network: "stellar-testnet", public_key: "GAAAA" }] })), "ana@example.com", valid)).toEqual({ status: "not_found" });
    expect(pickSolanaWallet(body(user({ wallets: [{ network: "solana-devnet", public_key: "not-an-address" }] })), "ana@example.com", valid)).toEqual({ status: "not_found" });
  });
  it("refuses to guess between two different wallets", () => {
    const r = pickSolanaWallet(body(user(), user({ id: "u2", wallets: [{ network: "solana-devnet", public_key: SOL2 }] })), "ana@example.com", valid);
    expect(r.status).toBe("unavailable");
  });
  it("fails closed on a malformed answer", () => {
    for (const bad of [null, {}, { success: false }, { success: true, content: { items: "x" } }, "text"]) {
      expect(pickSolanaWallet(bad, "a@b.co", valid).status).toBe("unavailable");
    }
  });
});

describe("getPollarDirectory", () => {
  const ok = (b: unknown) => vi.fn(async () => new Response(JSON.stringify(b), { status: 200 }));
  it("is off without a key, and refuses a Live (mainnet) key", () => {
    expect(getPollarDirectory(valid, {})).toBeNull();
    const err = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(getPollarDirectory(valid, { POLLAR_SECRET_KEY: "sec_mainnet_abc" })).toBeNull();
    err.mockRestore();
  });
  it("sends the secret key only in the API-key header and asks for the email", async () => {
    const f = ok(body(user()));
    const dir = getPollarDirectory(valid, { POLLAR_SECRET_KEY: "sec_testnet_abc" }, f as unknown as typeof fetch)!;
    expect(await dir.solanaWalletForEmail("Ana@Example.com")).toMatchObject({ status: "found", wallet: SOL });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://server.api.pollar.xyz/v3/users?q=ana%40example.com");
    expect((init.headers as Record<string, string>)["x-pollar-api-key"]).toBe("sec_testnet_abc");
    expect(url).not.toContain("sec_testnet");
  });
  it("reports unavailable on HTTP errors and network failures", async () => {
    const bad = getPollarDirectory(valid, { POLLAR_SECRET_KEY: "sec_testnet_abc" }, (async () => new Response("no", { status: 403 })) as unknown as typeof fetch)!;
    expect((await bad.solanaWalletForEmail("a@b.co")).status).toBe("unavailable");
    const down = getPollarDirectory(valid, { POLLAR_SECRET_KEY: "sec_testnet_abc" }, (async () => { throw new Error("offline"); }) as unknown as typeof fetch)!;
    expect((await down.solanaWalletForEmail("a@b.co")).status).toBe("unavailable");
  });
});

describe("pickStellarWallet", async () => {
  const { pickStellarWallet } = await import("./pollar");
  const G = "GAMTSZTTFACUXEXD2ACDF3Y745TPWA3S4ZUWYEEBMNC6635T2JWMIQZD";
  const okG = (a: string) => a === G;
  const u = (over: Record<string, unknown> = {}) => ({ id: "u1", email: "ana@example.com", providers: ["google"], wallets: [{ network: "stellar-testnet", public_key: G }, { network: "solana-devnet", public_key: "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU" }], ...over });
  const env = (...items: unknown[]) => ({ success: true, content: { items } });
  it("returns the Stellar testnet wallet of a verified email, with the same provider rule as Solana", () => {
    expect(pickStellarWallet(env(u()), "Ana@Example.com", okG)).toEqual({ status: "found", wallet: G, userId: "u1" });
    expect(pickStellarWallet(env(u({ providers: ["google", "github"] })), "ana@example.com", okG)).toEqual({ status: "not_found" });
  });
  it("never accepts mainnet/public networks, Solana wallets or contract addresses", () => {
    expect(pickStellarWallet(env(u({ wallets: [{ network: "stellar-mainnet", public_key: G }] })), "ana@example.com", okG)).toEqual({ status: "not_found" });
    expect(pickStellarWallet(env(u({ wallets: [{ network: "stellar-public", public_key: G }] })), "ana@example.com", okG)).toEqual({ status: "not_found" });
    expect(pickStellarWallet(env(u({ wallets: [{ network: "stellar-testnet", public_key: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA" }] })), "ana@example.com", () => true)).toEqual({ status: "not_found" });
  });
  it("the directory exposes both chains and dispatches by chain", async () => {
    const f = (async () => new Response(JSON.stringify(env(u())), { status: 200 })) as unknown as typeof fetch;
    const dir = getPollarDirectory((a) => a === G || a.length === 44, { POLLAR_SECRET_KEY: "sec_testnet_abc" }, f)!;
    expect(await dir.walletForEmail("stellar", "ana@example.com")).toMatchObject({ status: "found", wallet: G });
    expect((await dir.walletForEmail("solana", "ana@example.com")).status).toBe("found");
  });
});
