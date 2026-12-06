import { NextResponse } from "next/server";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { createSupabaseServer } from "@/lib/supabase/server";
import { readerFor } from "@/server/http";

const FRIENDBOT = "https://friendbot.stellar.org";

// Test XLM for the person's OWN linked wallet, so it can pay network fees. Stellar TESTNET only: friendbot hands out worthless test coins.
// It does not take an address from the browser: the wallet comes from the database (the one this person proved). A wallet that is
// already funded is not an error ("account already funded") and the answer says so.
export async function POST() {
  const supabase = await createSupabaseServer();
  const admin = createSupabaseAdmin();
  if (!supabase || !admin) return NextResponse.json({ error: "Server is not configured" }, { status: 503 });
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in first" }, { status: 401 });
  const { data } = await admin.from("user_wallets").select("wallet").eq("user_id", user.id).maybeSingle();
  const wallet = data?.wallet as string | undefined;
  if (!wallet || !readerFor("stellar").validateAddress(wallet)) return NextResponse.json({ error: "Your wallet is not ready yet.", code: "no_wallet" }, { status: 409 });
  try {
    const res = await fetch(`${FRIENDBOT}/?addr=${encodeURIComponent(wallet)}`, { signal: AbortSignal.timeout(20_000) });
    if (res.ok) return NextResponse.json({ funded: true });
    const body = (await res.json().catch(() => ({}))) as { detail?: string };
    if (/already funded/i.test(body.detail ?? "")) return NextResponse.json({ funded: false, already: true });
    return NextResponse.json({ error: "The test faucet did not answer. Try again in a moment.", code: "faucet_unavailable" }, { status: 502 });
  } catch {
    return NextResponse.json({ error: "The test faucet did not answer. Try again in a moment.", code: "faucet_unavailable" }, { status: 502 });
  }
}
