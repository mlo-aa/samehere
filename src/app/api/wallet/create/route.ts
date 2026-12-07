import { NextResponse } from "next/server";
import { z } from "zod";
import { deriveContractAddress } from "passkey-kit";
import { createLimiter, sponsorConfig, sponsorErrorResponse, walletContext } from "@/server/walletRoute";
import { WALLET_WASM_HASH, sponsorDeployWallet } from "@/server/sponsor";

const Body = z.object({
  keyId: z.string().min(16).max(200), publicKeyHex: z.string().regex(/^04[0-9a-f]{128}$/), contractId: z.string().regex(/^C[A-Z2-7]{55}$/),
  deployer: z.string().regex(/^G[A-Z2-7]{55}$/), signedTx: z.string().min(1).max(20_000),
});

// Deploys the person's passkey wallet (fees paid by the sponsor) and saves it, NOT yet verified. Checked field by field in sponsorDeployWallet.
export async function POST(request: Request) {
  const ctx = await walletContext();
  if (ctx instanceof NextResponse) return ctx;
  const cfg = sponsorConfig();
  if (!cfg) return NextResponse.json({ error: "Wallet creation is not available right now", code: "not_configured" }, { status: 503 });
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const { data: existing } = await ctx.admin.from("user_wallets").select("wallet").eq("user_id", ctx.user.id).maybeSingle();
  if (existing) return NextResponse.json({ error: "This account already has a wallet", code: "wallet_exists", wallet: existing.wallet }, { status: 409 });
  if (!createLimiter.take(ctx.user.id)) return NextResponse.json({ error: "Too many tries. Wait a while.", code: "rate_limited" }, { status: 429 });
  try {
    const sent = await sponsorDeployWallet(cfg, parsed.data, (k, d, p) => deriveContractAddress(k, d, p));
    const { error } = await ctx.admin.rpc("save_user_wallet", {
      _user: ctx.user.id, _wallet: parsed.data.contractId, _credential: parsed.data.keyId, _public_key: parsed.data.publicKeyHex,
      _tx: sent.hash, _ledger: sent.ledger, _wasm: WALLET_WASM_HASH,
    });
    if (error) { console.error("[wallet/create] could not save", error.message); return NextResponse.json({ error: "Could not save your wallet", code: "save_failed" }, { status: 500 }); }
    return NextResponse.json({ wallet: parsed.data.contractId, tx: sent.hash, ledger: sent.ledger });
  } catch (e) {
    return sponsorErrorResponse(e);
  }
}
