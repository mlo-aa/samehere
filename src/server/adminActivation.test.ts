import { describe, expect, it } from "vitest";
import { FakeOnchainAdapter } from "@/chain/testing/fakeOnchain";
import { FakeWallet } from "@/chain/testing/common";
import { resolveMyInvites, type ActivationStore, type MyInvite } from "./adminActivation";
import type { PollarDirectory, WalletLookup } from "./pollar";

const asset = { code: "USDC", id: "FakeMint1111", decimals: 6 };
const dir = (r: WalletLookup): PollarDirectory => ({ solanaWalletForEmail: async () => r, stellarWalletForEmail: async () => r, walletForEmail: async () => r });

async function world() {
  const chain = new FakeOnchainAdapter();
  const creator = new FakeWallet("Admin0Wallet1");
  const t = await chain.createTreasury({ members: [creator.address], threshold: 1, asset }, creator);
  const invites: MyInvite[] = [{ id: "i1", orgId: "org1", multisigRef: t.multisigRef, wallet: null, addedOnChain: false }];
  const calls: string[] = [];
  const store: ActivationStore = {
    invitesForEmail: async () => invites,
    linkWallet: async (id, w) => { calls.push(`link:${id}:${w}`); invites[0].wallet = w; },
    activate: async (org, w) => { calls.push(`activate:${org}:${w}`); },
  };
  return { chain, creator, t, store, calls };
}
const user = { email: "Ana@x.co" };
const link = { emailLinkSession: true };

describe("resolveMyInvites", () => {
  it("tells the screen which chain each invitation is on, so it only asks for a Stellar account when it needs one", async () => {
    const w = await world();
    const mk = (chain: "solana" | "stellar"): ActivationStore => ({ ...w.store, invitesForEmail: async () => [{ id: "i1", orgId: "org1", chain, multisigRef: w.t.multisigRef, wallet: null, addedOnChain: false }] });
    const nf = dir({ status: "not_found" });
    expect(await resolveMyInvites({ directory: nf, reader: w.chain, store: mk("stellar") }, user, link)).toEqual([{ orgId: "org1", chain: "stellar", stage: "needs_wallet" }]);
    expect(await resolveMyInvites({ directory: nf, reader: w.chain, store: mk("solana") }, user, link)).toEqual([{ orgId: "org1", chain: "solana", stage: "needs_wallet" }]);
  });
  it("refuses a session that did not come from an email link, before touching anything", async () => {
    const w = await world();
    await expect(resolveMyInvites({ directory: dir({ status: "found", wallet: "Admin0Wallet1", userId: "u" }), reader: w.chain, store: w.store }, user, { emailLinkSession: false })).rejects.toThrow(/link/);
    expect(w.calls).toEqual([]);
  });
  it("tells the person to create their wallet when Pollar has none for that email", async () => {
    const w = await world();
    expect(await resolveMyInvites({ directory: dir({ status: "not_found" }), reader: w.chain, store: w.store }, user, link)).toEqual([{ orgId: "org1", stage: "needs_wallet" }]);
    expect(w.calls).toEqual([]);
  });
  it("links the wallet Pollar reports but does NOT activate until an admin put it on the shared account", async () => {
    const w = await world();
    const r = await resolveMyInvites({ directory: dir({ status: "found", wallet: "Admin1Wallet1", userId: "u" }), reader: w.chain, store: w.store }, user, link);
    expect(r).toEqual([{ orgId: "org1", stage: "waiting_for_admin", wallet: "Admin1Wallet1" }]);
    expect(w.calls).toEqual(["link:i1:Admin1Wallet1"]);
  });
  it("activates with the wallet Pollar reports, once the chain lists it", async () => {
    const w = await world();
    await w.chain.addMember(w.t, { member: "Admin1Wallet1", declared: { threshold: 2, members: 3 } }, w.creator);
    const r = await resolveMyInvites({ directory: dir({ status: "found", wallet: "Admin1Wallet1", userId: "u" }), reader: w.chain, store: w.store }, user, link);
    expect(r).toEqual([{ orgId: "org1", stage: "active" }]);
    expect(w.calls).toEqual(["link:i1:Admin1Wallet1", "activate:org1:Admin1Wallet1"]);
  });
  it("a member of the shared account who is a DIFFERENT wallet than Pollar's cannot take the seat", async () => {
    const w = await world();
    await w.chain.addMember(w.t, { member: "Admin2Wallet1", declared: { threshold: 2, members: 3 } }, w.creator); // the seat belongs to another wallet
    const r = await resolveMyInvites({ directory: dir({ status: "found", wallet: "Admin1Wallet1", userId: "u" }), reader: w.chain, store: w.store }, user, link);
    expect(r[0].stage).toBe("waiting_for_admin");
    expect(w.calls.some((c) => c.startsWith("activate"))).toBe(false);
  });
  it("reports an unavailable wallet service, no key configured, and an unreadable chain without activating", async () => {
    const w = await world();
    expect(await resolveMyInvites({ directory: null, reader: w.chain, store: w.store }, user, link)).toEqual([{ orgId: "org1", stage: "wallet_service_unavailable" }]);
    expect(await resolveMyInvites({ directory: dir({ status: "unavailable", reason: "x" }), reader: w.chain, store: w.store }, user, link)).toEqual([{ orgId: "org1", stage: "wallet_service_unavailable" }]);
    const broken = { ...w.chain, getTreasuryConfig: async () => { throw new Error("down"); } } as unknown as FakeOnchainAdapter;
    const r = await resolveMyInvites({ directory: dir({ status: "found", wallet: "Admin0Wallet1", userId: "u" }), reader: broken, store: w.store }, user, link);
    expect(r[0].stage).toBe("chain_unavailable");
    expect(w.calls.some((c) => c.startsWith("activate"))).toBe(false);
  });
});
