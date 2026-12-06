// Cavos settings. Both values are public by design (they ship in the browser). Without them there is no wallet and the app says so.
// `appSalt` must NEVER change once people have wallets: every address is derived from it.
export const CAVOS_APP_ID = process.env.NEXT_PUBLIC_CAVOS_APP_ID?.trim() ?? "";
export const CAVOS_APP_SALT = process.env.NEXT_PUBLIC_CAVOS_APP_SALT?.trim() ?? "";
export const cavosConfigured = CAVOS_APP_ID !== "" && CAVOS_APP_SALT !== "";

/** Which Cavos console environment (appId) this build talks to. Set from VERCEL_ENV in next.config.ts. */
export const cavosEnvironment = (): "development" | "production" => (process.env.NEXT_PUBLIC_CAVOS_ENV === "production" ? "production" : "development");

/**
 * Stellar testnet only (CLAUDE.md rule 4). Social recovery is ON (enabled in the Cavos console, Development): signing in to samehere on a
 * new browser or phone authorizes that device through Cavos' attested enclave, with no passkey. `socialRecovery: true` uses the kit's
 * built-in attestation policy (DEFAULT_SOCIAL_RECOVERY_ATTESTATION, shipped and versioned in @cavos/kit); we pin nothing of our own.
 */
const CONFIG = Object.freeze({
  appId: CAVOS_APP_ID, chains: ["stellar"] as ("stellar")[], network: "testnet" as const, appSalt: CAVOS_APP_SALT,
  environment: cavosEnvironment(), socialRecovery: true as const, deviceApproval: "enclave" as const,
});
/** ALWAYS the same object: connect and every later call (enroll a passkey, ...) must see exactly the same appId, appSalt and environment. */
export const cavosConfig = () => CONFIG;
export const CAVOS_MODAL = { appName: "samehere" } as const;

/**
 * The wallet-passkey UI ("Add passkey" button and the one-time offer) is off unless NEXT_PUBLIC_CAVOS_PASSKEY is "1" or "true".
 * Off by default while Cavos looks into the vault's "invalid ghash tag" error. A function (not a constant) so tests can flip it.
 */
export const cavosPasskeyEnabled = (): boolean => /^(1|true)$/i.test(process.env.NEXT_PUBLIC_CAVOS_PASSKEY?.trim() ?? "");
