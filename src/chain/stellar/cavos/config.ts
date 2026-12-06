// Cavos settings. Both values are public by design (they ship in the browser). Without them there is no wallet and the app says so.
// `appSalt` must NEVER change once people have wallets: every address is derived from it.
export const CAVOS_APP_ID = process.env.NEXT_PUBLIC_CAVOS_APP_ID?.trim() ?? "";
export const CAVOS_APP_SALT = process.env.NEXT_PUBLIC_CAVOS_APP_SALT?.trim() ?? "";
export const cavosConfigured = CAVOS_APP_ID !== "" && CAVOS_APP_SALT !== "";

/**
 * Stellar testnet only (CLAUDE.md rule 4). No `socialRecovery` / `socialRecoveryAttestation`: with an external sign-in (Supabase) there is no
 * social credential, so the kit's recovery client could never get one and the wallet would ask to "sign in again with Google, Apple or an
 * email code". The device passkey (enclave approval) is the backup.
 */
export const cavosConfig = () => ({
  appId: CAVOS_APP_ID, chains: ["stellar"] as ("stellar")[], network: "testnet" as const, appSalt: CAVOS_APP_SALT,
  deviceApproval: "enclave" as const,
});
export const CAVOS_MODAL = { appName: "samehere" } as const;
