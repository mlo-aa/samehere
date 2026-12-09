import { NextResponse } from "next/server";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { createSupabaseServer } from "@/lib/supabase/server";
import { createRateLimiter } from "@/server/rateLimit";
import { fundWallet } from "@/server/fundWallet";
import { payFromFunder } from "@/chain/stellar/funder";
import { readerFor } from "@/server/http";

const limiter = createRateLimiter(6, 10 * 60_000); // per person; a cost brake for friendbot, not a security boundary

const TEXT = {
  faucet_unavailable: "The test faucet did not answer. Try again in a moment.",
  network_unavailable: "We could not reach the network. Check your connection and try again.",
  bad_address: "Your wallet is not ready yet.",
  wallet_mismatch: "Your account is linked to a different wallet. Reload the page and try again.",
} as const;

// Test XLM so the wallet can pay network fees. Stellar TESTNET only. It runs BEFORE the wallet is linked (linking needs the account on the
// chain), so the browser may name the address, but only while that account does not exist on testnet yet (see src/server/fundWallet.ts).
export async function POST(req: Request) {
  const supabase = await createSupabaseServer();
  const admin = createSupabaseAdmin();
  if (!supabase || !admin) { console.error("[wallet/fund] server is not configured (Supabase keys missing)"); return NextResponse.json({ error: "Server is not configured" }, { status: 503 }); }
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in first" }, { status: 401 });
  if (!limiter.take(user.id)) { console.error("[wallet/fund] rate limited", { userId: user.id }); return NextResponse.json({ error: "Too many tries. Wait a few minutes.", code: "rate_limited" }, { status: 429 }); }

  const body = (await req.json().catch(() => ({}))) as { wallet?: unknown };
  const requested = typeof body.wallet === "string" && body.wallet ? body.wallet : null;
  const { data, error } = await admin.from("user_wallets").select("wallet").eq("user_id", user.id).maybeSingle();
  if (error) { console.error("[wallet/fund] could not read user_wallets", { userId: user.id, message: error.message }); return NextResponse.json({ error: TEXT.network_unavailable, code: "network_unavailable" }, { status: 502 }); }

  const r = await fundWallet({ userId: user.id, linked: (data?.wallet as string | undefined) ?? null, requested }, {
    validate: (a) => readerFor("stellar").validateAddress(a),
    pay: process.env.TESTNET_FUNDER_SECRET ? (to, xlm) => payFromFunder(process.env.TESTNET_FUNDER_SECRET!, to, xlm) : undefined,
  });
  if (!r.ok) return NextResponse.json({ error: TEXT[r.code], code: r.code }, { status: r.status });
  return NextResponse.json({ funded: r.funded, exists: r.exists });
}
