// Cavos settings. Both values are public by design (they ship in the browser). Without them there is no wallet and the app says so.
// `appSalt` must NEVER change once people have wallets: every address is derived from it.
export const CAVOS_APP_ID = process.env.NEXT_PUBLIC_CAVOS_APP_ID?.trim() ?? "";
export const CAVOS_APP_SALT = process.env.NEXT_PUBLIC_CAVOS_APP_SALT?.trim() ?? "";
export const cavosConfigured = CAVOS_APP_ID !== "" && CAVOS_APP_SALT !== "";

/** Which Cavos console environment (appId) this build talks to. Set from VERCEL_ENV in next.config.ts. */
export const cavosEnvironment = (): "development" | "production" => (process.env.NEXT_PUBLIC_CAVOS_ENV === "production" ? "production" : "development");

/**
 * Stellar testnet only (CLAUDE.md rule 4). Default: `deviceApproval: "passkey"`, NO social recovery, so a brand-new person gets a wallet on their first
 * device with just their samehere (Supabase) login.
 *
 * Why not `socialRecovery: true` + `deviceApproval: "enclave"` (tried in ab217d5): with an external identity the kit has no social credential
 * (the enclave only accepts a raw Google/Apple id_token, or a token its own email/GitHub/Telegram login minted), and while social recovery is on the kit
 * refuses to create the wallet at all ("this wallet is protected by recovery. Sign in again with Google, Apple or an email code to continue").
 * It stays available behind NEXT_PUBLIC_CAVOS_RECOVERY=on for when we have a credential to give it.
 */
const BASE = { appId: CAVOS_APP_ID, chains: ["stellar"] as ("stellar")[], network: "testnet" as const, appSalt: CAVOS_APP_SALT, environment: cavosEnvironment() };
/** NEXT_PUBLIC_CAVOS_RECOVERY=on (or 1/true) turns social recovery + the enclave on. Off by default: see above. */
export const cavosRecoveryEnabled = (): boolean => /^(1|on|true)$/i.test(process.env.NEXT_PUBLIC_CAVOS_RECOVERY?.trim() ?? "");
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
