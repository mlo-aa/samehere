import { describe, expect, it } from "vitest";
import { FakeOnchainAdapter } from "@/chain/testing/fakeOnchain";
import { FakeWallet } from "@/chain/testing/common";
import { resolveMyInvites, type ActivationStore, type MyInvite } from "./adminActivation";

const asset = { code: "USDC", id: "FakeMint1111", decimals: 6 };

async function world(myWallet: string | null) {
  const chain = new FakeOnchainAdapter();
  const creator = new FakeWallet("Admin0Wallet1");
  const t = await chain.createTreasury({ members: [creator.address], threshold: 1, asset }, creator);
  const invites: MyInvite[] = [{ id: "i1", orgId: "org1", chain: "stellar", multisigRef: t.multisigRef, wallet: null, addedOnChain: false }];
  const calls: string[] = [];
  const store: ActivationStore = {
    invitesForEmail: async () => invites,
    walletOfUser: async () => myWallet,
    linkWallet: async (id, w) => { calls.push(`link:${id}:${w}`); invites[0].wallet = w; },
    activate: async (org, w) => { calls.push(`activate:${org}:${w}`); },
  };
  return { chain, creator, t, store, calls };
}
const user = { id: "u1", email: "Ana@x.co" };
const link = { emailLinkSession: true };

describe("resolveMyInvites (wallets)", () => {
  it("says the wallet is not ready while the person has not opened their wallet yet", async () => {
    const w = await world(null);
    expect(await resolveMyInvites({ reader: w.chain, store: w.store }, user, link)).toEqual([{ orgId: "org1", chain: "stellar", stage: "needs_wallet" }]);
    expect(w.calls).toEqual([]);
  });
  it("refuses a session that did not come from an email link: nothing is claimed", async () => {
    const w = await world("Admin1Wallet1");
    await expect(resolveMyInvites({ reader: w.chain, store: w.store }, user, { emailLinkSession: false })).rejects.toThrow(/link/);
    expect(w.calls).toEqual([]);
  });
  it("links the proven wallet but does NOT activate until an admin put it on the shared account", async () => {
    const w = await world("Admin1Wallet1");
    const r = await resolveMyInvites({ reader: w.chain, store: w.store }, user, link);
    expect(r).toEqual([{ orgId: "org1", chain: "stellar", stage: "waiting_for_admin", wallet: "Admin1Wallet1" }]);
    expect(w.calls).toEqual(["link:i1:Admin1Wallet1"]);
  });
  it("activates once the chain lists that wallet", async () => {
    const w = await world("Admin1Wallet1");
    await w.chain.addMember(w.t, { member: "Admin1Wallet1", declared: { threshold: 2, members: 3 } }, w.creator);
    const r = await resolveMyInvites({ reader: w.chain, store: w.store }, user, link);
    expect(r).toEqual([{ orgId: "org1", chain: "stellar", stage: "active" }]);
    expect(w.calls).toContain("activate:org1:Admin1Wallet1");
  });
  it("a member of the shared account who is a DIFFERENT wallet than the person's own cannot take the seat", async () => {
    const w = await world("Admin2Wallet1");
    await w.chain.addMember(w.t, { member: "Admin1Wallet1", declared: { threshold: 2, members: 3 } }, w.creator);
    const r = await resolveMyInvites({ reader: w.chain, store: w.store }, user, link);
    expect(r[0].stage).toBe("waiting_for_admin");
    expect(w.calls.some((c) => c.startsWith("activate"))).toBe(false);
  });
  it("says the chain is unavailable instead of guessing", async () => {
    const w = await world("Admin1Wallet1");
    const broken = { ...w.chain, getTreasuryConfig: async () => { throw new Error("rpc down"); } } as unknown as typeof w.chain;
    const r = await resolveMyInvites({ reader: broken, store: w.store }, user, link);
    expect(r[0].stage).toBe("chain_unavailable");
  });

  it("an invitation accepted with its own link/code needs no email-link session (a password session is enough)", async () => {
    const w = await world("W");
    const store: ActivationStore = { ...w.store, invitesForEmail: async () => [{ id: "i1", orgId: "org1", chain: "stellar", multisigRef: w.t.multisigRef, wallet: null, addedOnChain: false, acceptedByUser: true }] };
    const r = await resolveMyInvites({ reader: w.chain, store }, user, { emailLinkSession: false });
    expect(r).toEqual([{ orgId: "org1", chain: "stellar", stage: "waiting_for_admin", wallet: "W" }]);
  });
  it("a legacy (email) invitation still needs the email link; mixed ones only process the accepted one", async () => {
    const w = await world("W");
    const base = { orgId: "org1", chain: "stellar" as const, multisigRef: w.t.multisigRef, wallet: null, addedOnChain: false };
    const legacyOnly: ActivationStore = { ...w.store, invitesForEmail: async () => [{ id: "i1", ...base }] };
    await expect(resolveMyInvites({ reader: w.chain, store: legacyOnly }, user, { emailLinkSession: false })).rejects.toThrow(/invitation link/);
    const mixed: ActivationStore = { ...w.store, invitesForEmail: async () => [{ id: "i1", ...base }, { id: "i2", ...base, acceptedByUser: true }] };
    expect(await resolveMyInvites({ reader: w.chain, store: mixed }, user, { emailLinkSession: false })).toHaveLength(1);
  });
  it("looks only at the invitation of the organization just accepted: an older organization of the same account is never touched", async () => {
    const w = await world("Admin1Wallet1");
    const calls: string[] = [];
    const old: MyInvite = { id: "i0", orgId: "old-org", chain: "stellar", multisigRef: w.t.multisigRef, wallet: "Admin1Wallet1", addedOnChain: true, acceptedByUser: true };
    const fresh: MyInvite = { id: "i1", orgId: "new-org", chain: "stellar", multisigRef: w.t.multisigRef, wallet: null, addedOnChain: false, acceptedByUser: true };
    await w.chain.addMember(w.t, { member: "Admin1Wallet1", declared: { threshold: 1, members: 2 } }, w.creator);
    const store: ActivationStore = { invitesForEmail: async () => [old, fresh], walletOfUser: async () => "Admin1Wallet1", linkWallet: async (id) => { calls.push(`link:${id}`); }, activate: async (org) => { calls.push(`activate:${org}`); } };
    const r = await resolveMyInvites({ reader: w.chain, store }, user, { emailLinkSession: false, orgId: "new-org" });
    expect(r).toEqual([{ orgId: "new-org", chain: "stellar", stage: "active" }]);
    expect(calls).toEqual(["link:i1", "activate:new-org"]);
  });
});
