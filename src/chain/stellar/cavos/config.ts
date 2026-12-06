// Cavos settings. Both values are public by design (they ship in the browser). Without them there is no wallet and the app says so.
// `appSalt` must NEVER change once people have wallets: every address is derived from it.
export const CAVOS_APP_ID = process.env.NEXT_PUBLIC_CAVOS_APP_ID?.trim() ?? "";
export const CAVOS_APP_SALT = process.env.NEXT_PUBLIC_CAVOS_APP_SALT?.trim() ?? "";
export const cavosConfigured = CAVOS_APP_ID !== "" && CAVOS_APP_SALT !== "";

/** Which Cavos console environment (appId) this build talks to. Set from VERCEL_ENV in next.config.ts. */
export const cavosEnvironment = (): "development" | "production" => (process.env.NEXT_PUBLIC_CAVOS_ENV === "production" ? "production" : "development");

/**
 * Stellar testnet only (CLAUDE.md rule 4). No `socialRecovery` / `socialRecoveryAttestation`: with an external sign-in (Supabase) there is no
 * social credential, so the kit's recovery client could never get one and the wallet would ask to "sign in again with Google, Apple or an
 * email code". New devices are approved with a passkey (`deviceApproval: "passkey"`), not the enclave (which needs social recovery).
 */
export const cavosConfig = () => ({
  appId: CAVOS_APP_ID, chains: ["stellar"] as ("stellar")[], network: "testnet" as const, appSalt: CAVOS_APP_SALT,
  environment: cavosEnvironment(), deviceApproval: "passkey" as const,
});
export const CAVOS_MODAL = { appName: "samehere" } as const;
