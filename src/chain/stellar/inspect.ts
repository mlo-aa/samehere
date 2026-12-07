// Read-only facts about a deployed treasury, for the private metrics page: which WASM it runs and which contract version that is.
import { createHash } from "node:crypto";
import type { rpc } from "@stellar/stellar-sdk";
import { server, view } from "./common";

export interface ContractFacts {
  /** Hex SHA-256 of the WASM the instance runs; null when it could not be read. */
  wasmHash: string | null;
  /** The contract's `version()`: 2 or more for v2, 1 for the first contract (it has no version()), null when the chain could not be read. */
  version: number | null;
}

/** The WASM hash of a contract instance: the SHA-256 of the code it runs (that is exactly how the network names uploaded code). */
export async function contractWasmHash(srv: rpc.Server, contractId: string): Promise<string | null> {
  const wasm = await srv.getContractWasmByContractId(contractId);
  return wasm.length ? createHash("sha256").update(wasm).digest("hex") : null;
}

/** WASM hash first (one cheap read); `version()` only when the hash is not the one we know (an upgraded or older contract). */
export async function inspectTreasury(rpcUrl: string, contractId: string, knownV2Hash?: string): Promise<ContractFacts> {
  const srv = server({ rpcUrl });
  let wasmHash: string | null = null;
  try { wasmHash = await contractWasmHash(srv, contractId); } catch { /* try version() below */ }
  if (wasmHash && knownV2Hash && wasmHash === knownV2Hash.toLowerCase()) return { wasmHash, version: 2 };
  try {
    return { wasmHash, version: Number(await view(srv, contractId, "version")) };
  } catch {
    // v1 has no version(): the simulation fails with a contract error. A network failure is NOT a v1: only call it v1 if the hash was read.
    return { wasmHash, version: wasmHash ? 1 : null };
  }
}
