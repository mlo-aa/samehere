// "This wallet really is the one this person controls": the wallet they proved when it was linked (user_wallets, written only by the
// server after a signed challenge and an on-chain signer check). The browser never says "trust me": it names a wallet and the server
// compares it with its own record.
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { WalletProofError } from "./walletProof";

export async function requireLinkedWallet(admin: SupabaseClient, userId: string, wallet: string): Promise<void> {
  const { data, error } = await admin.from("user_wallets").select("wallet").eq("user_id", userId).maybeSingle();
  if (error) throw new Error("Could not read your wallet");
  if (!data?.wallet || data.wallet !== wallet) throw new WalletProofError("Your wallet is not ready yet. Wait a moment and try again.", "bad_signature");
}
