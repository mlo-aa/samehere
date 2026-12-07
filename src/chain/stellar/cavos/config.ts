// Cavos settings. Both values are public by design (they ship in the browser). Without them there is no wallet and the app says so.
// `appSalt` must NEVER change once people have wallets: every address is derived from it.
export const CAVOS_APP_ID = process.env.NEXT_PUBLIC_CAVOS_APP_ID?.trim() ?? "";
export const CAVOS_APP_SALT = process.env.NEXT_PUBLIC_CAVOS_APP_SALT?.trim() ?? "";
export const cavosConfigured = CAVOS_APP_ID !== "" && CAVOS_APP_SALT !== "";

/** Which Cavos console environment (appId) this build talks to. Set from VERCEL_ENV in next.config.ts. */
export const cavosEnvironment = (): "development" | "production" => (process.env.NEXT_PUBLIC_CAVOS_ENV === "production" ? "production" : "development");

/**
 * Stellar testnet only (CLAUDE.md rule 4). Recovery on: `socialRecovery: true` + `deviceApproval: "enclave"`. Recovery off: `deviceApproval: "passkey"`, no
 * social recovery, so a brand-new person gets a wallet on their first device with just their samehere (Supabase) login and a second device cannot open it.
 *
 * Why the enclave needs an emailed code (tried in ab217d5): with an external identity the kit has no social credential (the enclave only accepts a raw
 * Google/Apple id_token, or a token its own email/GitHub/Telegram login minted), and while social recovery is on the kit refuses to create or restore a wallet
 * until it gets one ("this wallet is protected by recovery. Sign in again with Google, Apple or an email code to continue"). So the bridge asks for the code
 * Cavos emails (see CavosBridge) and hands the enclave's token to the kit.
 */
const BASE = { appId: CAVOS_APP_ID, chains: ["stellar"] as ("stellar")[], network: "testnet" as const, appSalt: CAVOS_APP_SALT, environment: cavosEnvironment() };
/**
 * Recovery by email code (the Cavos enclave). ON in the Cavos *development* environment, OFF in production until that dashboard is set up:
 * NEXT_PUBLIC_CAVOS_RECOVERY=on|1|true forces it on, off|0|false forces it off. The person's samehere (Supabase) token stays the identity (sub = user id,
 * so addresses do not change); the emailed code is only the recovery proof and is asked just to create a wallet or to open it on a new device.
 */
export const cavosRecoveryEnabled = (): boolean => {
  const v = (process.env.NEXT_PUBLIC_CAVOS_RECOVERY ?? "").trim().toLowerCase();
  if (/^(0|off|false)$/.test(v)) return false;
  if (/^(1|on|true)$/.test(v)) return true;
  return cavosEnvironment() === "development";
};
const CONFIG = Object.freeze(cavosRecoveryEnabled() ? { ...BASE, socialRecovery: true as const, deviceApproval: "enclave" as const } : { ...BASE, deviceApproval: "passkey" as const });
/** ALWAYS the same object: connect and every later call (connect, sign, ...) must see exactly the same appId, appSalt and environment. */
export const cavosConfig = () => CONFIG;
export const CAVOS_MODAL = { appName: "samehere" } as const;

/** Show Cavos' real error code and message on screen: in every non-production build and on Vercel previews (phones have no console). Never in production. */
export const cavosDebugEnabled = (): boolean => process.env.NODE_ENV !== "production" || process.env.NEXT_PUBLIC_DEPLOY_ENV === "preview";
