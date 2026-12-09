// Pollar settings. The publishable key is public by design (it ships in the browser). Without it there is no wallet and the app says so.
// Stellar testnet only (CLAUDE.md rule 4): a key for Live (`pub_mainnet_`) is ignored.
export const POLLAR_KEY = process.env.NEXT_PUBLIC_POLLAR_PUBLISHABLE_KEY?.trim() ?? "";
export const pollarConfigured = POLLAR_KEY.startsWith("pub_testnet_");

/** Show Pollar's real error code and reason on screen: in every non-production build and on Vercel previews (phones have no console). Never in production. */
export const pollarDebugEnabled = (): boolean => process.env.NODE_ENV !== "production" || process.env.NEXT_PUBLIC_DEPLOY_ENV === "preview";
