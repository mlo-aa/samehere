import type { ChainConfig } from "@/chain/registry";
import { SOLANA_RPC_URL, STELLAR_RPC_URL, STELLAR_TREASURY_WASM_HASH } from "@/lib/supabase/env";

/** Chain configuration, test networks only. Used by the server and by the browser. */
export const CHAIN_CONFIG: ChainConfig = {
  solana: { rpcUrl: SOLANA_RPC_URL, cluster: "devnet" },
  stellar: { rpcUrl: STELLAR_RPC_URL, ...(STELLAR_TREASURY_WASM_HASH ? { wasmHash: STELLAR_TREASURY_WASM_HASH } : {}) },
};
