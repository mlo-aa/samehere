import { NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { errorResponse, readerFor, requestDomain } from "@/server/http";
import { createRateLimiter } from "@/server/rateLimit";
import { issueWalletChallenge, loginNonceStore } from "@/server/walletProof";

const Body = z.object({ wallet: z.string().min(1).max(64) });
const limiter = createRateLimiter(20, 10 * 60_000); // per network address: a brake against filling the table, not a security boundary

// Step 1 of signing in with the wallet: a one-time challenge for a wallet address (valid 5 minutes). Needs no session: that is the point.
export async function POST(request: Request) {
  const admin = createSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: "Server is not configured" }, { status: 503 });
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  if (!limiter.take(ip)) return NextResponse.json({ error: "Too many tries. Wait a few minutes.", code: "rate_limited" }, { status: 429 });
  try {
    return NextResponse.json(await issueWalletChallenge(readerFor("stellar"), loginNonceStore(admin), { domain: requestDomain(request), userId: "", wallet: parsed.data.wallet, purpose: "sign-in" }));
  } catch (e) {
    return errorResponse(e);
  }
}
