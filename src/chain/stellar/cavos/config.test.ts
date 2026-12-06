import { describe, expect, it, vi } from "vitest";
import { cavosConfig, cavosDebugEnabled, cavosRecoveryEnabled } from "./config";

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
  it("NEXT_PUBLIC_CAVOS_RECOVERY=off is the escape hatch back to passkey approval without social recovery", () => {
    for (const v of ["off", "0", "false", " OFF "]) { vi.stubEnv("NEXT_PUBLIC_CAVOS_RECOVERY", v); expect(cavosRecoveryEnabled()).toBe(false); }
    for (const v of ["", "on", "1"]) { vi.stubEnv("NEXT_PUBLIC_CAVOS_RECOVERY", v); expect(cavosRecoveryEnabled()).toBe(true); }
    vi.unstubAllEnvs();
  });
  it("the on-screen Cavos error is for development and previews, never production", () => {
    vi.stubEnv("NODE_ENV", "production"); vi.stubEnv("NEXT_PUBLIC_DEPLOY_ENV", "production");
    expect(cavosDebugEnabled()).toBe(false);
    vi.stubEnv("NEXT_PUBLIC_DEPLOY_ENV", "preview");
    expect(cavosDebugEnabled()).toBe(true);
    vi.stubEnv("NODE_ENV", "development"); vi.stubEnv("NEXT_PUBLIC_DEPLOY_ENV", "");
    expect(cavosDebugEnabled()).toBe(true);
    vi.unstubAllEnvs();
  });
});
