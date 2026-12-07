import { NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { createSupabaseServer } from "@/lib/supabase/server";
import { relinkVerdict } from "@/server/walletRelink";
import { errorResponse, readerFor, requestDomain } from "@/server/http";
import { supabaseNonceStore, verifyWalletOwnership } from "@/server/walletProof";

const Body = z.object({
  wallet: z.string().min(1).max(64),
  nonce: z.string().min(1).max(200),
  signature: z.string().min(1).max(400),
  /** The person's Pollar wallet is a different address than the one linked: replace the link (only allowed when the old wallet is on no shared account). */
  replace: z.boolean().optional(),
  /** How the person signed in to Pollar (it decides which wallet Pollar gives them). Remembered to explain a later mismatch; it never decides ownership. */
  method: z.enum(["email", "google", "github", "oidc"]).optional(),
});

/** Which wallet this person already has linked (null if none). Read through RLS: only their own row. */
export async function GET() {
  const supabase = await createSupabaseServer();
  if (!supabase) return NextResponse.json({ error: "Server is not configured" }, { status: 503 });
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in first" }, { status: 401 });
  const { data } = await supabase.from("user_wallets").select("wallet, login_method").eq("user_id", user.id).maybeSingle();
  return NextResponse.json({ wallet: (data?.wallet as string | undefined) ?? null, method: (data?.login_method as string | undefined) ?? null });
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
  const { wallet, nonce, signature, replace, method } = parsed.data;
  try {
    await verifyWalletOwnership(readerFor("stellar"), supabaseNonceStore(admin), {
      domain: requestDomain(request), userId: user.id, wallet, purpose: "link-wallet", nonce, signature,
    });
    const { error } = await admin.rpc("link_user_wallet", { _user: user.id, _wallet: wallet, _control: wallet });
    if (error && replace && /wallet_conflict/.test(error.message)) return await replaceLink(admin, user.id, wallet, method);
    if (error) {
      const conflict = /wallet_conflict/.test(error.message);
      return NextResponse.json({ error: conflict ? "This account already has a different wallet." : "Could not save your wallet", code: conflict ? "wallet_conflict" : "save_failed" }, { status: conflict ? 409 : 500 });
    }
    if (method) await admin.rpc("set_wallet_login_method", { _user: user.id, _method: method, _force: false });
    return NextResponse.json({ wallet });
  } catch (e) {
    return errorResponse(e);
  }
}

async function replaceLink(admin: NonNullable<ReturnType<typeof createSupabaseAdmin>>, userId: string, wallet: string, method?: string) {
  const { data: current } = await admin.from("user_wallets").select("wallet, login_method").eq("user_id", userId).maybeSingle();
  const old = (current?.wallet as string | undefined) ?? null;
  const linkedMethod = (current?.login_method as string | undefined) ?? null;
  if (!old || old === wallet) return NextResponse.json({ wallet });
  const verdict = await relinkVerdict({
    reader: readerFor,
    async orgsOf(uid, w) {
      const ids = new Set<string>();
      for (const q of [admin.from("members").select("org_id").eq("user_id", uid), admin.from("members").select("org_id").eq("wallet", w), admin.from("admin_invites").select("org_id").eq("wallet", w)]) {
        const { data, error } = await q;
        if (error) throw new Error("read failed");
        for (const r of data ?? []) ids.add(r.org_id as string);
      }
      if (ids.size === 0) return [];
      const { data, error } = await admin.from("organizations").select("multisig_ref, chain").in("id", [...ids]);
      if (error) throw new Error("read failed");
      return (data ?? []).map((o) => ({ multisigRef: o.multisig_ref as string, chain: o.chain as "solana" | "stellar" }));
    },
  }, userId, old).catch(() => "unknown" as const);
  if (verdict === "member") return NextResponse.json({ error: "Your account's wallet is already part of a shared account. Open your wallet with the original account you used first.", code: "wallet_is_member", linkedMethod }, { status: 409 });
  if (verdict === "unknown") return NextResponse.json({ error: "We could not check your wallet on the network. Try again in a moment.", code: "network_unavailable" }, { status: 503 });
  const now = new Date().toISOString();
  const upd = await admin.from("user_wallets").update({ wallet, control_key: wallet, verified_at: now }).eq("user_id", userId);
  if (upd.error) return NextResponse.json({ error: "Could not save your wallet", code: "save_failed" }, { status: 500 });
  if (method) await admin.rpc("set_wallet_login_method", { _user: userId, _method: method, _force: true });
  await admin.from("members").update({ wallet, wallet_verified_at: now }).eq("user_id", userId).eq("wallet", old);
  await admin.from("admin_invites").update({ wallet, wallet_linked_at: now }).eq("wallet", old);
  return NextResponse.json({ wallet, replaced: true });
}
