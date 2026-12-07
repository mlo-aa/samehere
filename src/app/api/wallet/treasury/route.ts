import { NextResponse } from "next/server";
import { sponsorDeployTreasury } from "@/server/sponsor";
import { sponsorConfig, sponsorErrorResponse, sponsorLimiter, verifiedWallet, walletContext } from "@/server/walletRoute";

// Deploys an EMPTY treasury (the sponsor is the deployer, because a passkey wallet cannot deploy contracts). The person's wallet then calls `initialize`.
export async function POST() {
  const ctx = await walletContext();
  if (ctx instanceof NextResponse) return ctx;
  const cfg = sponsorConfig();
  if (!cfg) return NextResponse.json({ error: "Creating organizations is not available right now", code: "not_configured" }, { status: 503 });
  if (!(await verifiedWallet(ctx))) return NextResponse.json({ error: "Open your wallet first", code: "wallet_not_verified" }, { status: 403 });
  if (!sponsorLimiter.take(ctx.user.id)) return NextResponse.json({ error: "Too many tries. Wait a few minutes.", code: "rate_limited" }, { status: 429 });
  try {
    const { contractId, sent } = await sponsorDeployTreasury(cfg);
    return NextResponse.json({ contractId, tx: sent.hash });
  } catch (e) {
    return sponsorErrorResponse(e);
  }
}
