// Public Supabase settings. Returns null when not configured so pages can say so instead of crashing.
export function getSupabaseEnv(): { url: string; anonKey: string } | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  return url && anonKey ? { url, anonKey } : null;
}

export const STELLAR_RPC_URL = process.env.NEXT_PUBLIC_STELLAR_RPC_URL || "https://soroban-testnet.stellar.org";
/** Hash of the uploaded treasury contract WASM (testnet). Public: it only says WHICH code a new treasury deploys. */
export const STELLAR_TREASURY_WASM_HASH = process.env.NEXT_PUBLIC_STELLAR_TREASURY_WASM_HASH || "";

export const SOLANA_RPC_URL = process.env.NEXT_PUBLIC_SOLANA_RPC_URL || "https://api.devnet.solana.com";
