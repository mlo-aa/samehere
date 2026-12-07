// Shared by the /api/wallet/* routes: the signed-in person, the service client, the sponsor settings and a per-person rate limit.
import { NextResponse } from "next/server";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { STELLAR_RPC_URL, STELLAR_TREASURY_WASM_HASH } from "@/lib/supabase/env";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { createSupabaseServer } from "@/lib/supabase/server";
import { SponsorError, type SponsorConfig } from "./sponsor";
import { createRateLimiter } from "./rateLimit";

export interface WalletCtx { user: User; admin: SupabaseClient }

/** The signed-in person + the service client, or the response to send back. */
export async function walletContext(): Promise<WalletCtx | NextResponse> {
  const supabase = await createSupabaseServer();
  const admin = createSupabaseAdmin();
  if (!supabase || !admin) return NextResponse.json({ error: "Server is not configured" }, { status: 503 });
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in first" }, { status: 401 });
  return { user, admin };
}

export const sponsorConfig = (env: Record<string, string | undefined> = process.env): SponsorConfig | null => {
  const funderSecret = env.TESTNET_FUNDER_SECRET?.trim();
  return funderSecret ? { funderSecret, rpcUrl: STELLAR_RPC_URL, treasuryWasmHash: STELLAR_TREASURY_WASM_HASH } : null;
};

export const sponsorLimiter = createRateLimiter(60, 10 * 60_000); // a cost brake per person, not a security boundary
export const createLimiter = createRateLimiter(5, 60 * 60_000);

export function sponsorErrorResponse(e: unknown): NextResponse {
  if (e instanceof SponsorError) {
    const status = e.code === "refused" ? 422 : e.code === "not_configured" ? 503 : 502;
    console.error("[wallet/sponsor]", e.code, e.message);
    return NextResponse.json({ error: e.message, code: e.code }, { status });
  }
  console.error("[wallet/sponsor] unexpected", e);
  return NextResponse.json({ error: "Something went wrong" }, { status: 500 });
}

/** The person's wallet row, only if they proved they hold its passkey. */
export async function verifiedWallet(ctx: WalletCtx) {
  const { data } = await ctx.admin.from("user_wallets").select("wallet, credential_id, public_key, verified_at").eq("user_id", ctx.user.id).maybeSingle();
  return data && data.verified_at ? (data as { wallet: string; credential_id: string; public_key: string }) : null;
}
