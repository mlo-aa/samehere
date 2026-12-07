// What the person sees about their own wallet: the linked wallet address (a C… passkey wallet) (user_wallets, owner-readable by RLS) and its test XLM balance from
// Horizon (testnet). A missing balance is `null` ("not available"), never an error: the page still shows the address.
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
const HORIZON = "https://horizon-testnet.stellar.org";

export interface WalletInfo { address: string; xlm: string | null }

export async function xlmBalance(address: string, fetcher: typeof fetch = fetch): Promise<string | null> {
  try {
    const res = await fetcher(`${HORIZON}/accounts/${address}`, { cache: "no-store", signal: AbortSignal.timeout(6000) });
    if (res.status === 404) return "0";
    if (!res.ok) return null;
    const body = (await res.json()) as { balances?: { asset_type?: string; balance?: string }[] };
    return body.balances?.find((b) => b.asset_type === "native")?.balance ?? "0";
  } catch { return null; }
}

export async function walletInfoFor(supabase: SupabaseClient, userId: string): Promise<WalletInfo | null> {
  const { data } = await supabase.from("user_wallets").select("wallet").eq("user_id", userId).maybeSingle();
  const address = data?.wallet as string | undefined;
  // A passkey wallet (C…) pays no network fee and holds no XLM: only classic accounts have a balance to show.
  return address ? { address, xlm: address.startsWith("G") ? await xlmBalance(address) : null } : null;
}
