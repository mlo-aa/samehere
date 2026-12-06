import { describe, expect, it } from "vitest";
import { cavosConfig } from "./config";

describe("cavosConfig", () => {
  it("turns social recovery on and authorizes new devices with the enclave (no passkey), in the development console outside production", () => {
    const c = cavosConfig() as Record<string, unknown>;
    expect(c).toMatchObject({ chains: ["stellar"], network: "testnet", socialRecovery: true, deviceApproval: "enclave", environment: "development" });
    expect(c).not.toHaveProperty("socialRecoveryAttestation"); // the kit's built-in policy, not one of ours
  });
  it("is one stable frozen object with a defined environment (connect and enroll must see exactly the same appId, appSalt and environment)", () => {
    expect(cavosConfig()).toBe(cavosConfig());
    expect(["development", "production"]).toContain(cavosConfig().environment);
    expect(Object.isFrozen(cavosConfig())).toBe(true);
  });
});
