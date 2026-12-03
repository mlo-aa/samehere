import { describe, expect, it, vi } from "vitest";
import { stellarPayoutStatus, type PayoutReader } from "./payout";

const G = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
const C = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
const ASSET = `USDC-${G}`;
const reader = (over: Partial<PayoutReader>): PayoutReader => ({ getAccountEntry: vi.fn(async () => ({})), getTrustline: vi.fn(async () => ({})), ...over });

describe("stellarPayoutStatus", () => {
  it("a funded account with the trustline is ok", async () => { expect(await stellarPayoutStatus(G, ASSET, reader({}))).toBe("ok"); });
  it("an account that does not exist is no_account (a warning, not an invalid address)", async () => {
    expect(await stellarPayoutStatus(G, ASSET, reader({ getAccountEntry: async () => { throw new Error("Account not found: G..."); } }))).toBe("no_account");
  });
  it("an account without the trustline is no_trustline", async () => {
    expect(await stellarPayoutStatus(G, ASSET, reader({ getTrustline: async () => { throw new Error("Trustline not found"); } }))).toBe("no_trustline");
  });
  it("a network failure is unknown, never a false warning", async () => {
    expect(await stellarPayoutStatus(G, ASSET, reader({ getAccountEntry: async () => { throw new Error("socket hang up"); } }))).toBe("unknown");
  });
  it("a contract address needs neither account nor trustline and is not even looked up", async () => {
    const r = reader({});
    expect(await stellarPayoutStatus(C, ASSET, r)).toBe("ok");
    expect(r.getAccountEntry).not.toHaveBeenCalled();
  });
});
