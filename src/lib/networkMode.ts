// The one place that knows whether this deployment moves real money. The UI shows a single, discreet "Test mode" badge from this and
// never names a network next to an amount. Today the chain is a test network by construction.
import type { ChainConfig } from "@/chain/registry";
import { CHAIN_CONFIG } from "./chainConfig";

export type NetworkMode = "test" | "live";

/** "live" only when every configured chain points at a main network. The Stellar adapter is fixed to the test network. */
export function networkModeOf(config: ChainConfig = CHAIN_CONFIG): NetworkMode {
  const solanaLive = config.solana?.cluster === "mainnet-beta";
  const stellarLive = false; // the Stellar adapter only talks to the test network
  return (config.solana ? solanaLive : true) && (config.stellar ? stellarLive : true) && (config.solana || config.stellar) ? "live" : "test";
}

export const NETWORK_MODE: NetworkMode = networkModeOf();
