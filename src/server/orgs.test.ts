import { describe, expect, it } from "vitest";
import { FakeOnchainAdapter } from "@/chain/testing/fakeOnchain";
import { FakeWallet } from "@/chain/testing/common";
import { OrgVerificationError, verifyNewOrganization } from "./orgs";

const asset = { code: "USDC", id: "FakeMint1111", decimals: 6 };
async function setup(members = 3, threshold = 2) {
  const chain = new FakeOnchainAdapter();
  const wallets = Array.from({ length: members }, (_, i) => new FakeWallet(`Member${i}Addr1`));
  const t = await chain.createTreasury({ members: wallets.map((w) => w.address), threshold, asset }, wallets[0]);
  return { chain, wallets, t };
}
const input = (t: { multisigRef: string }, wallet: string) => ({ name: "Orbit Community", displayName: "Admin Demo", multisigRef: t.multisigRef, wallet, asset });
const code = (p: Promise<unknown>) => p.then(() => "ok", (e) => (e instanceof OrgVerificationError ? e.code : "other"));

describe("verifyNewOrganization", () => {
  it("accepts an on-chain member and returns what the CHAIN says (3 members, threshold 2)", async () => {
    const { chain, wallets, t } = await setup();
    const v = await verifyNewOrganization(chain, input(t, wallets[1].address));
    expect(v.members).toEqual(wallets.map((w) => w.address));
    expect(v.threshold).toBe(2);
    expect(v.treasuryAddress).toBe(t.treasuryAddress);
  });
  it("rejects a wallet that is not a member of the multisig", async () => {
    const { chain, t } = await setup();
    expect(await code(verifyNewOrganization(chain, input(t, "Outsider0001")))).toBe("not_a_member");
  });
  it("rejects a multisig that does not exist on the chain", async () => {
    const { chain, wallets } = await setup();
    expect(await code(verifyNewOrganization(chain, input({ multisigRef: "NoSuchMultisig1" }, wallets[0].address)))).toBe("not_found");
  });
  it("rejects invalid input before touching the chain", async () => {
    const { chain, wallets, t } = await setup();
    const ok = input(t, wallets[0].address);
    for (const bad of [
      { ...ok, name: "  " }, { ...ok, displayName: "" }, { ...ok, multisigRef: "!!" }, { ...ok, wallet: "!!" },
      { ...ok, asset: { ...asset, id: "!!" } }, { ...ok, asset: { ...asset, decimals: 1.5 } }, { ...ok, asset: { ...asset, decimals: 19 } },
    ]) expect(await code(verifyNewOrganization(chain, bad))).toBe("invalid_input");
  });
  it("rejects a degenerate multisig (a single member)", async () => {
    const { chain, wallets, t } = await setup(1, 1);
    expect(await code(verifyNewOrganization(chain, input(t, wallets[0].address)))).toBe("bad_config");
  });
});

describe("verifyNewOrganization: admins added later", () => {
  const later = (t: { multisigRef: string }, wallet: string) => ({ ...input(t, wallet), team: "later" as const });
  it("accepts the creator alone at threshold 1", async () => {
    const { chain, wallets, t } = await setup(1, 1);
    const v = await verifyNewOrganization(chain, later(t, wallets[0].address));
    expect(v).toMatchObject({ members: [wallets[0].address], threshold: 1 });
  });
  it("the default (full) mode still refuses a lone creator", async () => {
    const { chain, wallets, t } = await setup(1, 1);
    expect(await code(verifyNewOrganization(chain, input(t, wallets[0].address)))).toBe("bad_config");
  });
  it("'later' refuses any account that is not exactly one member at threshold 1, and still needs the wallet to be a member", async () => {
    for (const [m, th] of [[2, 1], [3, 2], [2, 2]] as const) {
      const { chain, wallets, t } = await setup(m, th);
      expect(await code(verifyNewOrganization(chain, later(t, wallets[0].address))), `${m} members, threshold ${th}`).toBe("bad_config");
    }
    const { chain, t } = await setup(1, 1);
    expect(await code(verifyNewOrganization(chain, later(t, "Outsider0001")))).toBe("not_a_member");
  });

  it("'full' needs the whole team on the chain: at least 3 members and threshold 2, checked on the server", async () => {
    for (const [m, th] of [[2, 2], [2, 1], [3, 1], [1, 1]] as const) {
      const { chain, wallets, t } = await setup(m, th);
      expect(await code(verifyNewOrganization(chain, { ...input(t, wallets[0].address), team: "full" })), `${m} members, threshold ${th}`).toBe("bad_config");
    }
    const ok = await setup(3, 2);
    expect(await code(verifyNewOrganization(ok.chain, { ...input(ok.t, ok.wallets[0].address), team: "full" }))).toBe("ok");
  });
});
