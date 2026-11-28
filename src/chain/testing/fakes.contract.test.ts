import { describe, expect, it } from "vitest";
import { runChainContract, type ContractHarness } from "./contract";
import { FakeOnchainAdapter } from "./fakeOnchain";
import { FakeOffchainSigAdapter } from "./fakeOffchain";
import { FakeWallet, nextId } from "./common";

const asset = { code: "USDC", id: "FakeMint1111", decimals: 6 };

function harness(adapter: FakeOnchainAdapter | FakeOffchainSigAdapter): ContractHarness {
  return {
    reader: adapter, signer: adapter, asset,
    newWallet: async () => new FakeWallet(nextId("Wallet")),
    newAddress: async () => nextId("Recip"),
    deposit: async (t, amount) => adapter.deposit(t, amount, nextId("Payer")),
  };
}

runChainContract("FakeOnchainAdapter (Squads-style, approvals on chain)", () => harness(new FakeOnchainAdapter()));
runChainContract("FakeOffchainSigAdapter (Stellar-style, signatures off chain)", () => harness(new FakeOffchainSigAdapter()));

describe("fakes model the memo", () => {
  it.each([
    ["onchain", () => new FakeOnchainAdapter()],
    ["offchain", () => new FakeOffchainSigAdapter()],
  ] as const)("%s: the proposal carries the memo in its payload", async (_n, make) => {
    const a = make();
    const h = harness(a);
    const w = [await h.newWallet(), await h.newWallet()];
    const t = await a.createTreasury({ members: w.map((x) => x.address), threshold: 2, asset }, w[0]);
    const p = await a.createPaymentProposal(t, { to: await h.newAddress(), amountUnits: "1", memo: "a".repeat(64) }, w[0]);
    expect(p.payload).toEqual({ memo: "a".repeat(64) });
  });
});

describe("the two models really differ (so the contract is not tied to one)", () => {
  it("offchain: a payment settled with too few signatures does not verify", async () => {
    const a = new FakeOffchainSigAdapter();
    const h = harness(a);
    const w = [await h.newWallet(), await h.newWallet(), await h.newWallet()];
    const t = await a.createTreasury({ members: w.map((x) => x.address), threshold: 2, asset }, w[0]);
    await h.deposit(t, "10");
    const to = await h.newAddress();
    const p = await a.createPaymentProposal(t, { to, amountUnits: "5" }, w[0]);
    await a.approve(t, p, w[0]);
    await a.approve(t, p, w[1]);
    const { signature } = await a.execute(t, p, w[0]);
    // Verify against a stricter treasury view (threshold 3): the tx carries only 2 signatures.
    const strict = { ...t, threshold: 3 };
    expect((await a.verifyPayment(strict, { to, amountUnits: "5" }, signature)).ok).toBe(false);
    expect((await a.verifyPayment(t, { to, amountUnits: "5" }, signature)).ok).toBe(true);
  });
});
