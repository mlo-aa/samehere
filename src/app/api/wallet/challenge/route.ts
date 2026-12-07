import { NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { createSupabaseServer } from "@/lib/supabase/server";
import { errorResponse, readerFor, requestDomain } from "@/server/http";
import { issueWalletChallenge, supabaseNonceStore } from "@/server/walletProof";

const Body = z.object({ chain: z.enum(["solana", "stellar"]).default("solana"), wallet: z.string().min(1).max(64), purpose: z.enum(["register-organization", "claim-admin", "link-wallet"]) });

// Step 1 of proving wallet control: the server issues a one-time challenge (nonce valid for 5 minutes).
export async function POST(request: Request) {
  const supabase = await createSupabaseServer();
  const admin = createSupabaseAdmin();
  if (!supabase || !admin) return NextResponse.json({ error: "Server is not configured" }, { status: 503 });
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in first" }, { status: 401 });
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  try {
    const challenge = await issueWalletChallenge(readerFor(parsed.data.chain), supabaseNonceStore(admin), {
      domain: requestDomain(request), userId: user.id, wallet: parsed.data.wallet, purpose: parsed.data.purpose,
    });
    return NextResponse.json(challenge);
  } catch (e) {
    return errorResponse(e);
  }
}
