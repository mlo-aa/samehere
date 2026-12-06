import { describe, expect, it, vi } from "vitest";
import { cavosConfig, cavosDebugEnabled, cavosRecoveryEnabled } from "./config";

describe("cavosConfig", () => {
  it("defaults to passkey approval WITHOUT social recovery (a new Supabase user can get a wallet), in the development console outside production", () => {
    const c = cavosConfig() as Record<string, unknown>;
    expect(c).toMatchObject({ chains: ["stellar"], network: "testnet", deviceApproval: "passkey", environment: "development" });
    expect(c).not.toHaveProperty("socialRecovery");
    expect(c).not.toHaveProperty("socialRecoveryAttestation");
  });
  it("is one stable frozen object with a defined environment (connect and enroll must see exactly the same appId, appSalt and environment)", () => {
    expect(cavosConfig()).toBe(cavosConfig());
    expect(["development", "production"]).toContain(cavosConfig().environment);
    expect(Object.isFrozen(cavosConfig())).toBe(true);
  });
  it("NEXT_PUBLIC_CAVOS_RECOVERY=on is the opt-in for social recovery + enclave", () => {
    for (const v of ["", "off", "0", "false"]) { vi.stubEnv("NEXT_PUBLIC_CAVOS_RECOVERY", v); expect(cavosRecoveryEnabled()).toBe(false); }
    for (const v of ["on", "1", " TRUE "]) { vi.stubEnv("NEXT_PUBLIC_CAVOS_RECOVERY", v); expect(cavosRecoveryEnabled()).toBe(true); }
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
