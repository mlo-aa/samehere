import { describe, expect, it } from "vitest";
import type { ChainReader } from "@/chain/port";
import { relinkVerdict } from "./walletRelink";

const reader = (members: string[] | Error) => ({ getTreasuryConfig: async () => { if (members instanceof Error) throw members; return { members, threshold: 2, treasuryAddress: "C" }; } }) as unknown as ChainReader;
const org = { multisigRef: "C1", chain: "stellar" as const };

describe("relinkVerdict: may the person's linked wallet be replaced by their current Pollar wallet?", () => {
  it("free when the old wallet is on no shared account (no organizations, or not a member on the chain)", async () => {
    expect(await relinkVerdict({ orgsOf: async () => [], reader: () => reader([]) }, "u1", "GOLD")).toBe("free");
    expect(await relinkVerdict({ orgsOf: async () => [org], reader: () => reader(["GOTHER"]) }, "u1", "GOLD")).toBe("free");
  });
  it("member when the old wallet IS on the chain's member list of any shared account: the original account must be used", async () => {
    expect(await relinkVerdict({ orgsOf: async () => [org, { ...org, multisigRef: "C2" }], reader: () => reader(["GOLD", "GX"]) }, "u1", "GOLD")).toBe("member");
  });
  it("unknown (fail closed) when the chain cannot be read", async () => {
    expect(await relinkVerdict({ orgsOf: async () => [org], reader: () => reader(new Error("rpc down")) }, "u1", "GOLD")).toBe("unknown");
  });
});
