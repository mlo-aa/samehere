import { describe, expect, it } from "vitest";
import type { ChainReader } from "@/chain/port";
import { FakeOnchainAdapter } from "@/chain/testing/fakeOnchain";
import { FakeWallet } from "@/chain/testing/common";
import { ChainUnavailableError, ForbiddenError, assertOnChainAdmin } from "./auth";

const asset = { code: "USDC", id: "FakeMint1111", decimals: 6 };
async function setup() {
  const chain = new FakeOnchainAdapter();
  const w = [new FakeWallet("Member0Addr1"), new FakeWallet("Member1Addr1"), new FakeWallet("Member2Addr1")];
  const t = await chain.createTreasury({ members: w.map((x) => x.address), threshold: 2, asset }, w[0]);
  const admin = (wallet: string | null = w[0].address, over: Partial<{ role: string; wallet_verified_at: string | null }> = {}) =>
    ({ role: "admin", wallet, wallet_verified_at: "2026-01-01T00:00:00Z", ...over });
  return { chain, w, t, org: { multisig_ref: t.multisigRef }, admin };
}
const outcome = (p: Promise<unknown>) => p.then(() => "ok", (e) => (e as Error).constructor.name);

describe("assertOnChainAdmin", () => {
  it("allows an admin whose proven wallet is a member of the multisig on the chain", async () => {
    const { chain, org, admin, w } = await setup();
    expect(await assertOnChainAdmin(chain, org, admin())).toEqual({ wallet: w[0].address });
  });
  it("refuses a missing member and any non-admin role", async () => {
    const { chain, org, admin } = await setup();
    expect(await outcome(assertOnChainAdmin(chain, org, null))).toBe("ForbiddenError");
    for (const role of ["solicitante", "lector"]) expect(await outcome(assertOnChainAdmin(chain, org, admin(undefined, { role })))).toBe("ForbiddenError");
  });
  it("refuses an admin whose wallet was never proven", async () => {
    const { chain, org, admin } = await setup();
    expect(await outcome(assertOnChainAdmin(chain, org, admin(undefined, { wallet_verified_at: null })))).toBe("ForbiddenError");
    expect(await outcome(assertOnChainAdmin(chain, org, admin(null)))).toBe("ForbiddenError");
  });
  it("refuses an admin whose wallet is NOT (or no longer) a member of the multisig, whatever the database says", async () => {
    const { chain, org, admin } = await setup();
    await expect(assertOnChainAdmin(chain, org, admin("RemovedFromMultisig"))).rejects.toThrow(/no longer a member/);
  });
  it("fails closed when the chain cannot be read", async () => {
    const { admin } = await setup();
    const broken = { getTreasuryConfig: async () => { throw new Error("rpc down"); } } as unknown as ChainReader;
    expect(await outcome(assertOnChainAdmin(broken, { multisig_ref: "x" }, admin()))).toBe(ChainUnavailableError.name);
    expect(ForbiddenError.name).toBe("ForbiddenError");
  });
});
