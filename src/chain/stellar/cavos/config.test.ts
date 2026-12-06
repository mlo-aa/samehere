import { describe, expect, it } from "vitest";
import { cavosConfig } from "./config";

describe("cavosConfig", () => {
  it("has no social recovery (external sign-in has no social credential) and approves devices with a passkey, in the development console outside production", () => {
    const c = cavosConfig() as Record<string, unknown>;
    expect(c).not.toHaveProperty("socialRecovery");
    expect(c).not.toHaveProperty("socialRecoveryAttestation");
    expect(c).toMatchObject({ chains: ["stellar"], network: "testnet", deviceApproval: "passkey", environment: "development" });
  });
});
