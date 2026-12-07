import { NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { createSupabaseServer } from "@/lib/supabase/server";
import { errorResponse, readerFor, requestDomain } from "@/server/http";
import { supabaseNonceStore, verifyWalletOwnership } from "@/server/walletProof";

const Body = z.object({
  wallet: z.string().min(1).max(64),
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

// Links the person's Pollar wallet to their account. The browser has the wallet sign a one-time challenge (SEP-53); the server checks that
// signature against the G address itself, and only then writes the wallet (service role).
export async function POST(request: Request) {
  const supabase = await createSupabaseServer();
  const admin = createSupabaseAdmin();
  if (!supabase || !admin) return NextResponse.json({ error: "Server is not configured" }, { status: 503 });
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in first" }, { status: 401 });
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const { wallet, nonce, signature } = parsed.data;
  try {
    await verifyWalletOwnership(readerFor("stellar"), supabaseNonceStore(admin), {
      domain: requestDomain(request), userId: user.id, wallet, purpose: "link-wallet", nonce, signature,
    });
    const { error } = await admin.rpc("link_user_wallet", { _user: user.id, _wallet: wallet, _control: wallet });
    if (error) {
      const conflict = /wallet_conflict/.test(error.message);
      return NextResponse.json({ error: conflict ? "This account already has a different wallet." : "Could not save your wallet", code: conflict ? "wallet_conflict" : "save_failed" }, { status: conflict ? 409 : 500 });
    }
    return NextResponse.json({ wallet });
  } catch (e) {
    return errorResponse(e);
  }
}
