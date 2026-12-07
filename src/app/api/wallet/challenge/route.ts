import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { walletContext } from "@/server/walletRoute";

// Step 1 of proving the person holds their wallet's passkey: a one-time server challenge (valid 5 minutes).
export async function POST() {
  const ctx = await walletContext();
  if (ctx instanceof NextResponse) return ctx;
  const challenge = randomBytes(32).toString("base64url");
  const { error } = await ctx.admin.from("wallet_challenges").insert({ user_id: ctx.user.id, purpose: "link-wallet", challenge, expires_at: new Date(Date.now() + 5 * 60_000).toISOString() });
  if (error) { console.error("[wallet/challenge]", error.message); return NextResponse.json({ error: "Could not start" }, { status: 500 }); }
  return NextResponse.json({ challenge });
}
