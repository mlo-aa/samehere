import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import TestModeBadge from "@/components/TestModeBadge";
import { networkModeOf } from "./networkMode";

describe("network mode", () => {
  it("is test while any chain is a test network (Stellar always is; Solana unless it is mainnet-beta)", () => {
    expect(networkModeOf({ solana: { rpcUrl: "x", cluster: "devnet" } })).toBe("test");
    expect(networkModeOf({ stellar: { rpcUrl: "x" } })).toBe("test");
    expect(networkModeOf({ solana: { rpcUrl: "x", cluster: "mainnet-beta" } })).toBe("live");
  });
  it("the badge is the single indicator and names no network", () => {
    const html = renderToStaticMarkup(<TestModeBadge label="Test mode" title="No real money moves." />);
    expect(html).toContain("Test mode");
    expect(html).not.toMatch(/devnet|testnet|solana|stellar/i);
  });
});
