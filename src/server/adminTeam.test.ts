import { describe, expect, it } from "vitest";
import { DEFAULT_TEAM, paymentReadiness } from "@/domain/readiness";
import { FakeOnchainAdapter } from "@/chain/testing/fakeOnchain";
import { FakeWallet } from "@/chain/testing/common";
import { TeamError, checkReplaceVote, checkInvite, checkReplaceInvite, checkSeat, inviteStage, planAddMember, planFinishThreshold, planInvite, planReplace, teamIsComplete, type InviteRow } from "./adminTeam";

const inv = (over: Partial<InviteRow> = {}): InviteRow => ({ id: "i1", email: "b@x.co", wallet: null, wallet_linked_at: null, added_on_chain_at: null, ...over });
const code = (fn: () => unknown) => { try { fn(); return "ok"; } catch (e) { return e instanceof TeamError ? e.code : "other"; } };

describe("inviteStage", () => {
  it("is decided by what the chain says", () => {
    const chain = { members: ["A", "W"], threshold: 1 };
    expect(inviteStage(inv(), chain)).toBe("needs_wallet");
    expect(inviteStage(inv({ wallet: "W2" }), chain)).toBe("ready_to_add");
    expect(inviteStage(inv({ wallet: "W" }), chain)).toBe("on_chain");
    expect(inviteStage(inv({ wallet: "W", added_on_chain_at: "t" }), chain)).toBe("active");
    // an admin the chain no longer lists was replaced: a reader now, never offered "Add" again
    expect(inviteStage(inv({ wallet: "W", added_on_chain_at: "t" }), { members: ["A"], threshold: 1 })).toBe("replaced");
    expect(inviteStage(inv({ wallet: "W", added_on_chain_at: "t" }), null)).toBe("ready_to_add"); // chain unreadable: no conclusion
  });
});

describe("checkInvite", () => {
  const base = { declared: DEFAULT_TEAM, chain: { members: ["A"], threshold: 1 }, invites: [] as InviteRow[], memberEmails: [] as string[] };
  it("accepts two invitations for a lone creator, normalises the email, then the team is full", () => {
    expect(checkInvite({ ...base, email: " Ana@X.co " })).toBe("ana@x.co");
    const one = [inv({ email: "ana@x.co" })];
    expect(checkInvite({ ...base, invites: one, email: "bob@x.co" })).toBe("bob@x.co");
    expect(code(() => checkInvite({ ...base, invites: [...one, inv({ id: "i2", email: "bob@x.co" })], email: "cy@x.co" }))).toBe("team_full");
  });
  it("refuses duplicates, bad emails and any change once the threshold is above 1", () => {
    expect(code(() => checkInvite({ ...base, invites: [inv({ email: "ana@x.co" })], email: "ANA@x.co" }))).toBe("duplicate");
    expect(code(() => checkInvite({ ...base, memberEmails: ["me@x.co"], email: "me@x.co" }))).toBe("duplicate");
    expect(code(() => checkInvite({ ...base, email: "nope" }))).toBe("invalid_email");
    expect(code(() => checkInvite({ ...base, chain: { members: ["A", "B", "C"], threshold: 2 }, email: "z@x.co" }))).toBe("not_bootstrap");
  });
});

describe("checkSeat (invitation by link + code, no email)", () => {
  const declared = { threshold: 2, members: 3 };
  it("allows one while a seat is free and the team is being built", () => {
    expect(code(() => checkSeat({ declared, chain: { members: ["A"], threshold: 1 }, invites: [] }))).toBe("ok");
    expect(code(() => checkSeat({ declared, chain: { members: ["A"], threshold: 1 }, invites: [inv({ email: null })] }))).toBe("ok");
  });
  it("refuses when every seat has a person or an invitation, or when the account already asks for more than one approval", () => {
    expect(code(() => checkSeat({ declared, chain: { members: ["A"], threshold: 1 }, invites: [inv({ email: null }), inv({ id: "i2", email: null })] }))).toBe("team_full");
    expect(code(() => checkSeat({ declared, chain: { members: ["A", "B"], threshold: 2 }, invites: [] }))).toBe("not_bootstrap");
  });
});

describe("planAddMember", () => {
  const chain1 = { members: ["A"], threshold: 1 };
  it("keeps the threshold for the second member and raises it with the third", () => {
    expect(planAddMember({ declared: DEFAULT_TEAM, chain: chain1, invite: inv({ wallet: "W1" }) })).toEqual({ member: "W1" });
    expect(planAddMember({ declared: DEFAULT_TEAM, chain: { members: ["A", "W1"], threshold: 1 }, invite: inv({ wallet: "W2" }) })).toEqual({ member: "W2", newThreshold: 2 });
  });
  it("refuses without a wallet, with a wallet already on the account, off the bootstrap path, or when full", () => {
    expect(code(() => planAddMember({ declared: DEFAULT_TEAM, chain: chain1, invite: inv() }))).toBe("no_wallet");
    expect(code(() => planAddMember({ declared: DEFAULT_TEAM, chain: chain1, invite: inv({ wallet: "A" }) }))).toBe("already_member");
    expect(code(() => planAddMember({ declared: DEFAULT_TEAM, chain: { members: ["A", "B", "C"], threshold: 2 }, invite: inv({ wallet: "W" }) }))).toBe("not_bootstrap");
    expect(code(() => planAddMember({ declared: DEFAULT_TEAM, chain: { members: ["A", "B", "C"], threshold: 1 }, invite: inv({ wallet: "W" }) }))).toBe("team_full");
  });
});

describe("the whole bootstrap on the (fake) chain: payments stay off until 3 admins and threshold 2", () => {
  it("walks 1 -> 2 -> 3 admins and only then is the organization ready", async () => {
    const chain = new FakeOnchainAdapter();
    const [a, b, c] = [new FakeWallet("Admin0Wallet1"), new FakeWallet("Admin1Wallet1"), new FakeWallet("Admin2Wallet1")];
    const t = await chain.createTreasury({ members: [a.address], threshold: 1, asset: { code: "USDC", id: "FakeMint1111", decimals: 6 } }, a);
    const readiness = async () => { const c1 = await chain.getTreasuryConfig(t.multisigRef); return { cfg: c1, r: paymentReadiness(DEFAULT_TEAM, { threshold: c1.threshold, members: c1.members.length }) }; };
    expect((await readiness()).r).toMatchObject({ ready: false, reason: "needs_members", missingMembers: 2 });

    for (const [i, w] of [[1, b], [2, c]] as const) {
      const state = await chain.getTreasuryConfig(t.multisigRef);
      const plan = planAddMember({ declared: DEFAULT_TEAM, chain: state, invite: inv({ id: `i${i}`, wallet: w.address }) });
      await chain.addMember(t, { ...plan, declared: DEFAULT_TEAM }, a);
      const now = await readiness();
      expect(now.r.ready).toBe(i === 2);
    }
    expect((await readiness()).cfg).toMatchObject({ threshold: 2 });
  });
});

describe("finishing a stuck setup", () => {
  it("planFinishThreshold only exists for a full team at a low threshold, and one signature turns payments on", async () => {
    expect(planFinishThreshold({ declared: DEFAULT_TEAM, chain: { members: ["A", "B", "C"], threshold: 1 } })).toEqual({ newThreshold: 2 });
    expect(code(() => planFinishThreshold({ declared: DEFAULT_TEAM, chain: { members: ["A", "B"], threshold: 1 } }))).toBe("team_full");
    expect(code(() => planFinishThreshold({ declared: DEFAULT_TEAM, chain: { members: ["A", "B", "C"], threshold: 2 } }))).toBe("team_full");
    const chain = new FakeOnchainAdapter();
    const [a, b, c] = [new FakeWallet("Admin0Wallet1"), new FakeWallet("Admin1Wallet1"), new FakeWallet("Admin2Wallet1")];
    const t = await chain.createTreasury({ members: [a.address, b.address, c.address], threshold: 1, asset: { code: "USDC", id: "FakeMint1111", decimals: 6 } }, a);
    const before = await chain.getTreasuryConfig(t.multisigRef);
    expect(paymentReadiness(DEFAULT_TEAM, { threshold: before.threshold, members: before.members.length }).ready).toBe(false);
    await chain.addMember(t, { ...planFinishThreshold({ declared: DEFAULT_TEAM, chain: before }), declared: DEFAULT_TEAM }, a);
    const after = await chain.getTreasuryConfig(t.multisigRef);
    expect(paymentReadiness(DEFAULT_TEAM, { threshold: after.threshold, members: after.members.length })).toEqual({ ready: true });
  });
  it("planAddMember tells a stuck team that no member is needed", () => {
    expect(code(() => planAddMember({ declared: DEFAULT_TEAM, chain: { members: ["A", "B", "C"], threshold: 1 }, invite: inv({ wallet: "W" }) }))).toBe("team_full");
  });
});

describe("team rotation (contract v2)", () => {
  const W = (c: string) => "G" + c.repeat(55);
  const chain = { members: [W("A"), W("B"), W("C")], threshold: 2 };
  const inv = (over: Partial<InviteRow> = {}): InviteRow => ({ id: "i1", email: "n@x.test", wallet: W("N"), wallet_linked_at: null, added_on_chain_at: null, replaces_wallet: W("C"), ...over });
  it("an invitation to replace an admin needs no free seat and no bootstrap, but a v2 treasury and a real admin", () => {
    expect(() => checkReplaceInvite({ declared: DEFAULT_TEAM, version: 2, chain, invites: [], replaces: W("C") })).not.toThrow();
    expect(() => checkReplaceInvite({ declared: DEFAULT_TEAM, version: 1, chain, invites: [], replaces: W("C") })).toThrow(/cannot change its admins/);
    expect(() => checkReplaceInvite({ declared: DEFAULT_TEAM, version: 2, chain, invites: [], replaces: W("Z") })).toThrow(/not an admin/);
  });
  it("one open invitation per replaced admin", () => {
    expect(() => checkReplaceInvite({ declared: DEFAULT_TEAM, version: 2, chain, invites: [inv({ wallet: null })], replaces: W("C") })).toThrow(/already an invitation/);
    expect(() => checkReplaceInvite({ declared: DEFAULT_TEAM, version: 2, chain, invites: [inv({ wallet: null })], replaces: W("B") })).not.toThrow();
  });
  it("the plan says who leaves and who arrives, and refuses anything else", () => {
    expect(planReplace({ declared: DEFAULT_TEAM, version: 2, chain, invite: inv() })).toEqual({ replace: { old: W("C"), next: W("N") } });
    expect(() => planReplace({ declared: DEFAULT_TEAM, version: 1, chain, invite: inv() })).toThrow(TeamError);
    expect(() => planReplace({ declared: DEFAULT_TEAM, version: 2, chain, invite: inv({ wallet: null }) })).toThrow(/not created their wallet/);
    expect(() => planReplace({ declared: DEFAULT_TEAM, version: 2, chain, invite: inv({ wallet: W("B") }) })).toThrow(/already on the shared account/);
    expect(() => planReplace({ declared: DEFAULT_TEAM, version: 2, chain, invite: inv({ replaces_wallet: W("Z") }) })).toThrow(/no longer on the shared account/);
    expect(() => planReplace({ declared: DEFAULT_TEAM, version: 2, chain, invite: inv({ replaces_wallet: null }) })).toThrow(/not for a replacement/);
  });
  it("the stage follows the chain: ready to propose until the swap is executed, then on the account", () => {
    expect(inviteStage(inv(), chain)).toBe("ready_to_add");
    expect(inviteStage(inv(), { members: [W("A"), W("B"), W("N")], threshold: 2 })).toBe("on_chain");
  });
});

describe("an incomplete team adds people; only a complete team replaces them", () => {
  const W = (c: string) => "G" + c.repeat(55);
  const JAPAN = { threshold: 3, members: 3 }; // Japan 2027: declared 3 of 3, on chain 2 admins and threshold 1
  const incomplete = { members: [W("A"), W("B")], threshold: 1 };
  const complete = { members: [W("A"), W("B"), W("C")], threshold: 3 };
  const replacement = (over: Partial<InviteRow> = {}): InviteRow => ({ id: "i1", email: "n@x.test", wallet: W("N"), wallet_linked_at: null, added_on_chain_at: null, replaces_wallet: W("B"), ...over });

  it("the rule: complete means as many admins on the chain as declared", () => {
    expect(teamIsComplete(JAPAN, incomplete)).toBe(false);
    expect(teamIsComplete(JAPAN, complete)).toBe(true);
  });
  it("Japan 2027: an invitation with a ready wallet is ADDED (add_member), and the last seat raises the threshold to the declared one", () => {
    // even if the invitation was created as a replacement, the chain says there is a free seat
    expect(planInvite({ version: 2, declared: JAPAN, chain: incomplete, invite: replacement() })).toEqual({ member: W("N"), newThreshold: 3 });
    expect(planInvite({ version: 2, declared: JAPAN, chain: incomplete, invite: replacement({ replaces_wallet: null }) })).toEqual({ member: W("N"), newThreshold: 3 });
  });
  it("a seat that is not the last one adds without touching the threshold", () => {
    const plan = planInvite({ version: 2, declared: JAPAN, chain: { members: [W("A")], threshold: 1 }, invite: replacement() });
    expect(plan).toEqual({ member: W("N") });
  });
  it("a complete team swaps: the plan is propose_replace", () => {
    expect(planInvite({ version: 2, declared: JAPAN, chain: complete, invite: replacement({ replaces_wallet: W("C") }) })).toEqual({ replace: { old: W("C"), next: W("N") } });
  });
  it("propose_replace is blocked while the team is incomplete (server side)", () => {
    expect(code(() => planReplace({ version: 2, declared: JAPAN, chain: incomplete, invite: replacement() }))).toBe("team_incomplete");
    expect(code(() => checkReplaceInvite({ version: 2, declared: JAPAN, chain: incomplete, invites: [], replaces: W("B") }))).toBe("team_incomplete");
    expect(code(() => checkReplaceInvite({ version: 2, declared: JAPAN, chain: complete, invites: [], replaces: W("C") }))).toBe("ok");
  });
  it("an incomplete team whose threshold is already above 1 can neither add nor replace", () => {
    const stuck = { members: [W("A"), W("B")], threshold: 2 };
    expect(code(() => planInvite({ version: 2, declared: JAPAN, chain: stuck, invite: replacement() }))).toBe("not_bootstrap");
  });
});

describe("a replacement already open while the team is incomplete (Japan 2027)", () => {
  const W = (c: string) => "G" + c.repeat(55);
  const JAPAN = { threshold: 3, members: 3 };
  const incomplete = { members: [W("A"), W("B")], threshold: 1 };
  const complete = { members: [W("A"), W("B"), W("C")], threshold: 3 };
  const c = (fn: () => unknown) => { try { fn(); return "ok"; } catch (e) { return e instanceof TeamError ? e.code : "other"; } };

  it("approving or applying it is refused with team_incomplete while seats are free, and allowed once the team is complete", () => {
    expect(c(() => checkReplaceVote({ declared: JAPAN, chain: incomplete }))).toBe("team_incomplete");
    expect(c(() => checkReplaceVote({ declared: JAPAN, chain: complete }))).toBe("ok");
  });
  it("an admin cannot propose replacing themselves (the invitation or the plan)", () => {
    const invite: InviteRow = { id: "i1", email: "t@x.test", wallet: W("N"), wallet_linked_at: null, added_on_chain_at: null, replaces_wallet: W("B") };
    expect(c(() => checkReplaceInvite({ version: 2, declared: JAPAN, chain: complete, invites: [], replaces: W("B"), caller: W("B") }))).toBe("self_replace");
    expect(c(() => checkReplaceInvite({ version: 2, declared: JAPAN, chain: complete, invites: [], replaces: W("B"), caller: W("A") }))).toBe("ok");
    expect(c(() => planInvite({ version: 2, declared: JAPAN, chain: complete, invite, caller: W("B") }))).toBe("self_replace");
    expect(c(() => planInvite({ version: 2, declared: JAPAN, chain: complete, invite, caller: W("A") }))).toBe("ok");
  });
});
