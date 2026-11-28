import { Connection } from "@solana/web3.js";
import type { ChainReader, ChainSigner } from "../port";
import type { Cluster } from "./common";
import { SolanaReader } from "./reader";
import { SolanaSigner } from "./signer";

export interface SolanaConfig { rpcUrl: string; cluster?: Cluster }

export const createSolanaReader = (c: SolanaConfig): ChainReader => new SolanaReader(new Connection(c.rpcUrl, "confirmed"), c.cluster ?? "devnet");
export const createSolanaSigner = (c: SolanaConfig): ChainSigner => new SolanaSigner(new Connection(c.rpcUrl, "confirmed"));

export { SolanaReader, SolanaSigner };
