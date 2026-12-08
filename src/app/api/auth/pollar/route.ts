import { NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { createSupabaseServer } from "@/lib/supabase/server";
import { errorResponse, readerFor, requestDomain } from "@/server/http";
import { getPollarDirectory } from "@/server/pollarDirectory";
import { confirmPollarIdentity } from "@/server/pollarSignIn";
import { createRateLimiter } from "@/server/rateLimit";
import { loginNonceStore, verifyWalletOwnership } from "@/server/walletProof";

const Body = z.object({
  email: z.string().min(3).max(254),
  wallet: z.string().min(1).max(64),
  nonce: z.string().min(1).max(200),
  signature: z.string().min(1).max(400),
  /** How the person signed in to Pollar. Remembered with the wallet (see migration 0018); it never decides who the person is. */
  method: z.enum(["email", "google", "github", "oidc"]).optional(),
});
const limiter = createRateLimiter(10, 10 * 60_000); // per address and email; a brake on the paid Pollar lookup

// Step 2 of signing in with the wallet. The wallet signed the one-time challenge (SEP-53), and Pollar's server API says that email, verified
// by the email code or Google, owns that very wallet. Only then does the server open the samehere session for that email: the same account
// the person already has (or a new one). Nothing the browser says about the email is trusted without those two proofs.
export async function POST(request: Request) {
  const admin = createSupabaseAdmin();
  const supabase = await createSupabaseServer();
  if (!admin || !supabase) return NextResponse.json({ error: "Server is not configured" }, { status: 503 });
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const { email: claimed, wallet, nonce, signature, method } = parsed.data;
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  if (!limiter.take(`${ip}:${claimed.trim().toLowerCase()}`)) return NextResponse.json({ error: "Too many tries. Wait a few minutes.", code: "rate_limited" }, { status: 429 });
  try {
    await verifyWalletOwnership(readerFor("stellar"), loginNonceStore(admin), { domain: requestDomain(request), userId: "", wallet, purpose: "sign-in", nonce, signature });
    const email = await confirmPollarIdentity(getPollarDirectory(), claimed, wallet);

    // A magic-link token minted by the server and redeemed right here: it creates the account the first time and sets the session cookie.
    const { data: link, error: linkError } = await admin.auth.admin.generateLink({ type: "magiclink", email });
    const tokenHash = link?.properties?.hashed_token;
    const userId = link?.user?.id;
    if (linkError || !tokenHash || !userId) { console.error("[auth/pollar] could not mint the session", linkError?.message); return NextResponse.json({ error: "Could not sign you in", code: "session_failed" }, { status: 500 }); }
    // An account that was created with this email but never confirmed (someone signed up with a password for an email that is not theirs) must not
    // keep that password once the real owner proves the email here: scrub it before the account becomes confirmed.
    if (!link?.user?.email_confirmed_at) {
      const { error: scrubError } = await admin.auth.admin.updateUserById(userId, { password: `${crypto.randomUUID()}${crypto.randomUUID()}` });
      if (scrubError) { console.error("[auth/pollar] could not secure a new account", scrubError.message); return NextResponse.json({ error: "Could not sign you in", code: "session_failed" }, { status: 500 }); }
    }
    const { error: otpError } = await supabase.auth.verifyOtp({ type: "magiclink", token_hash: tokenHash });
    if (otpError) { console.error("[auth/pollar] could not open the session", otpError.message); return NextResponse.json({ error: "Could not sign you in", code: "session_failed" }, { status: 500 }); }

    // Link the wallet to the account. A conflict (another wallet already linked, or this wallet on another account) does not stop the sign-in:
    // the wallet screen deals with it afterwards, with its own rules (a wallet that is a member of a shared account is never relinked).
    const { error: walletError } = await admin.rpc("link_user_wallet", { _user: userId, _wallet: wallet, _control: wallet });
    if (!walletError && method) await admin.rpc("set_wallet_login_method", { _user: userId, _method: method, _force: false });
    return NextResponse.json({ ok: true, ...(walletError ? { walletLinked: false } : { walletLinked: true }) });
  } catch (e) {
    return errorResponse(e);
  }
}
