// Picks the adapter by `organizations.chain`. This is the only place that knows which adapters exist.
import type { ChainName, ChainReader, ChainSigner } from "./port";
import { createSolanaReader, createSolanaSigner, type SolanaConfig } from "./solana";
import { createStellarReader, createStellarSigner, DEFAULT_SOROBAN_RPC, type StellarConfig } from "./stellar";

export interface ChainConfig { solana?: SolanaConfig; stellar?: StellarConfig }

export function getChainReader(chain: ChainName, config: ChainConfig = {}): ChainReader {
  switch (chain) {
    case "solana": return createSolanaReader(requireSolana(config));
    case "stellar": return createStellarReader(config.stellar ?? { rpcUrl: DEFAULT_SOROBAN_RPC });
    default: return unknownChain(chain);
  }
}

export function getChainSigner(chain: ChainName, config: ChainConfig = {}): ChainSigner {
  switch (chain) {
    case "solana": return createSolanaSigner(requireSolana(config));
    case "stellar": return createStellarSigner(config.stellar ?? { rpcUrl: DEFAULT_SOROBAN_RPC });
    default: return unknownChain(chain);
  }
}

function requireSolana(config: ChainConfig): SolanaConfig {
  if (!config.solana?.rpcUrl) throw new Error("Solana RPC url is not configured (NEXT_PUBLIC_SOLANA_RPC_URL)");
  return config.solana;
}
function unknownChain(chain: never): never {
  throw new Error(`Unknown chain "${String(chain)}"`);
}
