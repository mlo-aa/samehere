import { describe, expect, it, vi } from "vitest";
import { cavosConfig, cavosDebugEnabled, cavosRecoveryEnabled } from "./config";

describe("cavosConfig", () => {
  it("in the development console it uses the enclave: social recovery on, device approval by the emailed code", () => {
    const c = cavosConfig() as Record<string, unknown>;
    expect(c).toMatchObject({ chains: ["stellar"], network: "testnet", deviceApproval: "enclave", socialRecovery: true, environment: "development" });
  });
  it("is one stable frozen object with a defined environment (connect and enroll must see exactly the same appId, appSalt and environment)", () => {
    expect(cavosConfig()).toBe(cavosConfig());
    expect(["development", "production"]).toContain(cavosConfig().environment);
    expect(Object.isFrozen(cavosConfig())).toBe(true);
  });
  it("recovery is ON by default in the development environment and OFF in production; NEXT_PUBLIC_CAVOS_RECOVERY forces either way", () => {
    for (const v of ["off", "0", "false", " OFF "]) { vi.stubEnv("NEXT_PUBLIC_CAVOS_RECOVERY", v); expect(cavosRecoveryEnabled()).toBe(false); }
    for (const v of ["on", "1", " TRUE "]) { vi.stubEnv("NEXT_PUBLIC_CAVOS_RECOVERY", v); expect(cavosRecoveryEnabled()).toBe(true); }
    vi.stubEnv("NEXT_PUBLIC_CAVOS_RECOVERY", "");
    vi.stubEnv("NEXT_PUBLIC_CAVOS_ENV", "development"); expect(cavosRecoveryEnabled()).toBe(true);
    vi.stubEnv("NEXT_PUBLIC_CAVOS_ENV", "production"); expect(cavosRecoveryEnabled()).toBe(false); // Production is untouched until its dashboard is set up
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
