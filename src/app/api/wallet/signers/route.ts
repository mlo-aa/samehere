import { NextResponse } from "next/server";
import { z } from "zod";
import { verifiedWallet, walletContext } from "@/server/walletRoute";

const Body = z.object({ credentialId: z.string().min(16).max(200), publicKeyHex: z.string().regex(/^04[0-9a-f]{128}$/), label: z.string().trim().max(60).optional() });

// Records a second passkey the person added as a signer of their wallet (the signer itself is added on-chain by the browser, signed by the first passkey).
export async function POST(request: Request) {
  const ctx = await walletContext();
  if (ctx instanceof NextResponse) return ctx;
  const w = await verifiedWallet(ctx);
  if (!w) return NextResponse.json({ error: "Open your wallet first", code: "wallet_not_verified" }, { status: 403 });
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const { error } = await ctx.admin.from("wallet_signers").upsert({ credential_id: parsed.data.credentialId, user_id: ctx.user.id, wallet: w.wallet, public_key: parsed.data.publicKeyHex, label: parsed.data.label ?? null }, { onConflict: "credential_id", ignoreDuplicates: true });
  if (error) { console.error("[wallet/signers]", error.message); return NextResponse.json({ error: "Could not save the passkey" }, { status: 500 }); }
  return NextResponse.json({ ok: true });
}
