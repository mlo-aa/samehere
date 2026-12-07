// Stellar (Soroban, TESTNET only). The treasury is our own contract (contracts/treasury): admins approve, nobody moves money alone.
import type { ChainReader, ChainSigner } from "../port";
import type { StellarConfig } from "./common";
import { StellarReader } from "./reader";
import { StellarSigner } from "./signer";

export type { StellarConfig } from "./common";
export { USDC_TESTNET, usdcTestnetAsset, DEFAULT_SOROBAN_RPC } from "./common";
export { inspectTreasury, type ContractFacts } from "./inspect";
export { StellarReader, StellarSigner };
export const createStellarReader = (cfg: StellarConfig): ChainReader => new StellarReader(cfg);
export const createStellarSigner = (cfg: StellarConfig): ChainSigner => new StellarSigner(cfg);
