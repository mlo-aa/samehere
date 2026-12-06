import { NextResponse } from "next/server";
import { z } from "zod";
import { cavosProofReader } from "@/chain/stellar/cavosProof";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { createSupabaseServer } from "@/lib/supabase/server";
import { errorResponse, requestDomain } from "@/server/http";
import { supabaseNonceStore, verifyWalletOwnership } from "@/server/walletProof";

const Body = z.object({
  wallet: z.string().min(1).max(64),
  controlKey: z.string().min(1).max(64),
  nonce: z.string().min(1).max(200),
  signature: z.string().min(1).max(400),
});

/** Which wallet this person already has linked (null if none). Read through RLS: only their own row. */
export async function GET() {
  const supabase = await createSupabaseServer();
  if (!supabase) return NextResponse.json({ error: "Server is not configured" }, { status: 503 });
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in first" }, { status: 401 });
  const { data } = await supabase.from("user_wallets").select("wallet").eq("user_id", user.id).maybeSingle();
  return NextResponse.json({ wallet: (data?.wallet as string | undefined) ?? null });
}

// Links the person's Cavos wallet to their account. The browser signs a one-time challenge with the wallet's control key; the server
// checks the signature AND that the key is a signer of that Stellar account, and only then writes the wallet (service role).
export async function POST(request: Request) {
  const supabase = await createSupabaseServer();
  const admin = createSupabaseAdmin();
  if (!supabase || !admin) return NextResponse.json({ error: "Server is not configured" }, { status: 503 });
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in first" }, { status: 401 });
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const { wallet, controlKey, nonce, signature } = parsed.data;
  try {
    await verifyWalletOwnership(cavosProofReader(controlKey), supabaseNonceStore(admin), {
      domain: requestDomain(request), userId: user.id, wallet, purpose: "link-wallet", nonce, signature,
    });
    const { error } = await admin.rpc("link_user_wallet", { _user: user.id, _wallet: wallet, _control: controlKey });
    if (error) {
      const conflict = /wallet_conflict/.test(error.message);
      return NextResponse.json({ error: conflict ? "This account already has a different wallet." : "Could not save your wallet", code: conflict ? "wallet_conflict" : "save_failed" }, { status: conflict ? 409 : 500 });
    }
    return NextResponse.json({ wallet });
  } catch (e) {
    return errorResponse(e);
  }
}
