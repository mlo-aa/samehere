// Is this a wallet address of the organization's network? Stellar: G... (account) or C... (contract). Solana: base58 public key.
// The chain SDKs load on demand (inside their adapter folders), so the form does not pay for them until someone types an address.
export type PayoutChain = "solana" | "stellar";

export async function isValidPayoutAddress(chain: PayoutChain, address: string): Promise<boolean> {
  const a = address.trim();
  if (!a) return false;
  try {
    return chain === "stellar" ? (await import("./stellar/address")).isValidStellarAddress(a) : (await import("./solana/address")).isValidSolanaAddress(a);
  } catch {
    return false;
  }
}

/** What the network says about a valid address. Never blocks a request: it only warns. */
export type PayoutStatus = "ok" | "no_account" | "no_trustline" | "unknown";
