import { PublicKey } from "@solana/web3.js";

/** A Solana public key in base58 (it must round-trip, so look-alike text is refused). */
export function isValidSolanaAddress(a: string): boolean {
  try { return new PublicKey(a).toBase58() === a; } catch { return false; }
}
