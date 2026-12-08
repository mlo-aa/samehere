import { describe, expect, it, vi } from "vitest";
import { getPollarDirectory, parseLookup, providersAreVerified } from "./pollarDirectory";

vi.mock("server-only", () => ({}));
const G = "G" + "A".repeat(55);
const user = (over: Record<string, unknown> = {}) => ({ id: "u1", email: "Ana@Example.com", providers: ["EMAIL"], wallet_public_key: G, wallets: [{ network: "STELLAR", public_key: G }], ...over });
const body = (...items: unknown[]) => ({ content: { items, total: items.length }, code: "SERVER_SDK_USERS_LIST", success: true });

describe("providersAreVerified: Pollar verifies the email only for the email code and Google", () => {
  it("accepts EMAIL and GOOGLE (any case), alone or together", () => {
    expect(providersAreVerified(["EMAIL"])).toBe(true);
    expect(providersAreVerified(["google"])).toBe(true);
    expect(providersAreVerified(["EMAIL", "GOOGLE"])).toBe(true);
  });
  it("refuses GitHub, wallets, anything extra, and an empty or odd list", () => {
    expect(providersAreVerified(["EMAIL", "GITHUB"])).toBe(false);
    expect(providersAreVerified(["WALLET"])).toBe(false);
    expect(providersAreVerified([])).toBe(false);
    expect(providersAreVerified(undefined)).toBe(false);
    expect(providersAreVerified([3])).toBe(false);
  });
});

describe("parseLookup", () => {
  it("finds the exact email (case-insensitive) and its single Stellar wallet", () => {
    expect(parseLookup(body(user()), "ana@example.com")).toEqual({ status: "found", email: "ana@example.com", wallet: G, verified: true, providers: ["email"] });
  });
  it("`q` is a search: a user whose email only contains the text is not the person", () => {
    expect(parseLookup(body(user({ email: "ana@example.com.evil.test" }), user({ email: "banana@example.com" })), "ana@example.com")).toEqual({ status: "not_found" });
  });
  it("picks the right user among several results", () => {
    const other = "G" + "B".repeat(55);
    const r = parseLookup(body(user({ email: "other@x.test", wallets: [{ network: "STELLAR", public_key: other }] }), user()), "ana@example.com");
    expect(r).toMatchObject({ status: "found", wallet: G });
  });
  it("never guesses a wallet: none, two, or a non-Stellar one is not found", () => {
    expect(parseLookup(body(user({ wallets: [] })), "ana@example.com")).toEqual({ status: "not_found" });
    expect(parseLookup(body(user({ wallets: [{ network: "SOLANA", public_key: "So1" }] })), "ana@example.com")).toEqual({ status: "not_found" });
    expect(parseLookup(body(user({ wallets: [{ network: "STELLAR", public_key: G }, { network: "STELLAR", public_key: "G" + "C".repeat(55) }] })), "ana@example.com")).toEqual({ status: "not_found" });
  });
  it("a GitHub-linked user is found but not verified", () => {
    expect(parseLookup(body(user({ providers: ["EMAIL", "GITHUB"] })), "ana@example.com")).toMatchObject({ status: "found", verified: false });
  });
  it("garbage is not found, never a crash", () => {
    for (const b of [null, {}, { content: null }, { content: { items: "x" } }]) expect(parseLookup(b, "ana@example.com")).toEqual({ status: "not_found" });
  });
});

describe("getPollarDirectory", () => {
  it("needs a Test mode secret key: no key or a Live key means no directory", () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(getPollarDirectory({})).toBeNull();
    expect(getPollarDirectory({ POLLAR_SECRET_KEY: "sec_mainnet_abc" })).toBeNull();
    err.mockRestore();
  });
  it("asks Pollar's server API with the key in the header and the email encoded", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify(body(user())), { status: 200 }));
    const dir = getPollarDirectory({ POLLAR_SECRET_KEY: "sec_testnet_abc" }, f as unknown as typeof fetch)!;
    expect(await dir.byEmail("ana+1@example.com")).toMatchObject({ status: "not_found" }); // the stub returns Ana, not ana+1
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://server.api.pollar.xyz/v3/users?q=ana%2B1%40example.com");
    expect((init.headers as Record<string, string>)["x-pollar-api-key"]).toBe("sec_testnet_abc");
  });
  it("a refusal or a network failure is `unavailable`, never `not found`", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const denied = getPollarDirectory({ POLLAR_SECRET_KEY: "sec_testnet_abc" }, (async () => new Response("no", { status: 403 })) as unknown as typeof fetch)!;
    const down = getPollarDirectory({ POLLAR_SECRET_KEY: "sec_testnet_abc" }, (async () => { throw new Error("offline"); }) as unknown as typeof fetch)!;
    expect(await denied.byEmail("a@b.co")).toEqual({ status: "unavailable" });
    expect(await down.byEmail("a@b.co")).toEqual({ status: "unavailable" });
    err.mockRestore();
  });
});
