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
const BASE = { appId: CAVOS_APP_ID, chains: ["stellar"] as ("stellar")[], network: "testnet" as const, appSalt: CAVOS_APP_SALT, environment: cavosEnvironment() };
/**
 * NEXT_PUBLIC_CAVOS_RECOVERY=off switches the app back to passkey approval WITHOUT social recovery (the config before ab217d5), for testing.
 * Why it exists: with an external (Supabase) identity the kit has no Google/Apple/email-enclave credential, and with `socialRecovery` on it refuses
 * to create the wallet ("this wallet is protected by recovery. Sign in again with Google, Apple or an email code to continue").
 */
export const cavosRecoveryEnabled = (): boolean => !/^(0|off|false)$/i.test(process.env.NEXT_PUBLIC_CAVOS_RECOVERY?.trim() ?? "");
const CONFIG = Object.freeze(cavosRecoveryEnabled() ? { ...BASE, socialRecovery: true as const, deviceApproval: "enclave" as const } : { ...BASE, deviceApproval: "passkey" as const });
/** ALWAYS the same object: connect and every later call (enroll a passkey, ...) must see exactly the same appId, appSalt and environment. */
export const cavosConfig = () => CONFIG;
export const CAVOS_MODAL = { appName: "samehere" } as const;

/**
 * The wallet-passkey UI ("Add passkey" button and the one-time offer) is off unless NEXT_PUBLIC_CAVOS_PASSKEY is "1" or "true".
 * Off by default while Cavos looks into the vault's "invalid ghash tag" error. A function (not a constant) so tests can flip it.
 */
export const cavosPasskeyEnabled = (): boolean => /^(1|true)$/i.test(process.env.NEXT_PUBLIC_CAVOS_PASSKEY?.trim() ?? "");

/** Show Cavos' real error code and message on screen: in every non-production build and on Vercel previews (phones have no console). Never in production. */
export const cavosDebugEnabled = (): boolean => process.env.NODE_ENV !== "production" || process.env.NEXT_PUBLIC_DEPLOY_ENV === "preview";
