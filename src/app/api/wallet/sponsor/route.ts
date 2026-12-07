import { NextResponse } from "next/server";
import { z } from "zod";
import { sponsorInvoke } from "@/server/sponsor";
import { sponsorConfig, sponsorErrorResponse, sponsorLimiter, verifiedWallet, walletContext } from "@/server/walletRoute";

const Body = z.object({ func: z.string().min(1).max(40_000), auth: z.array(z.string().min(1).max(40_000)).max(8) });

// Sends a contract call the person's passkey already signed; the sponsor pays the fee. Only people with a verified wallet.
export async function POST(request: Request) {
  const ctx = await walletContext();
  if (ctx instanceof NextResponse) return ctx;
  const cfg = sponsorConfig();
  if (!cfg) return NextResponse.json({ error: "Payments are not available right now", code: "not_configured" }, { status: 503 });
  if (!(await verifiedWallet(ctx))) return NextResponse.json({ error: "Open your wallet first", code: "wallet_not_verified" }, { status: 403 });
  if (!sponsorLimiter.take(ctx.user.id)) return NextResponse.json({ error: "Too many tries. Wait a few minutes.", code: "rate_limited" }, { status: 429 });
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  try {
    return NextResponse.json(await sponsorInvoke(cfg, parsed.data));
  } catch (e) {
    return sponsorErrorResponse(e);
  }
}
