import { NextResponse } from "next/server";
import { z } from "zod";
import { resolveRp } from "@/server/passkeyRp";
import { verifyWalletAssertion } from "@/server/walletAssertion";
import { walletContext } from "@/server/walletRoute";

const Body = z.object({
  challenge: z.string().min(20).max(100),
  assertion: z.object({
    id: z.string().max(300), rawId: z.string().max(300).optional(), type: z.string().max(40).optional(),
    response: z.object({ clientDataJSON: z.string().max(6000), authenticatorData: z.string().max(2000), signature: z.string().max(400), userHandle: z.string().max(400).nullish() }),
  }),
});

/** What the browser needs to open this person's wallet on ANY device: the address and the credential that controls it (public data). */
export async function GET(request: Request) {
  const ctx = await walletContext();
  if (ctx instanceof NextResponse) return ctx;
  const rp = resolveRp(request.headers.get("x-forwarded-host") ?? request.headers.get("host"));
  if (!rp) return NextResponse.json({ error: "This address cannot use passkeys", code: "rp_not_allowed" }, { status: 403 });
  const { data } = await ctx.admin.from("user_wallets")
    .select("wallet, credential_id, creation_tx, creation_ledger, birth_wasm_hash, verified_at").eq("user_id", ctx.user.id).maybeSingle();
  if (!data) return NextResponse.json({ wallet: null, rp: { id: rp.id, origin: rp.origin } });
  return NextResponse.json({
    rp: { id: rp.id, origin: rp.origin }, wallet: data.wallet, credentialId: data.credential_id, verified: !!data.verified_at,
    creationTx: data.creation_tx, creationLedger: data.creation_ledger, birthWasmHash: data.birth_wasm_hash,
  });
}

// Step 2: the passkey signed the challenge. The server checks it against the public key saved when the wallet was created, burns the challenge
// (single use) and only then marks the wallet as verified.
export async function POST(request: Request) {
  const ctx = await walletContext();
  if (ctx instanceof NextResponse) return ctx;
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const rp = resolveRp(request.headers.get("x-forwarded-host") ?? request.headers.get("host"));
  if (!rp) return NextResponse.json({ error: "This address cannot use passkeys", code: "rp_not_allowed" }, { status: 403 });
  const { data: row } = await ctx.admin.from("user_wallets").select("wallet, credential_id, public_key").eq("user_id", ctx.user.id).maybeSingle();
  // the assertion may come from the first passkey or from one added later in Settings
  let publicKeyHex: string | null = null; const credentialId = parsed.data.assertion.id;
  if (row?.credential_id === credentialId) publicKeyHex = row.public_key as string;
  else {
    const { data: s } = await ctx.admin.from("wallet_signers").select("public_key").eq("user_id", ctx.user.id).eq("credential_id", credentialId).maybeSingle();
    publicKeyHex = (s?.public_key as string | undefined) ?? null;
  }
  if (!row || !publicKeyHex) return NextResponse.json({ error: "Unknown wallet or passkey", code: "unknown_wallet" }, { status: 404 });
  const res = verifyWalletAssertion({ assertion: parsed.data.assertion, expectedChallenge: parsed.data.challenge, expectedCredentialId: credentialId, publicKeyHex, rpId: rp.id, origin: rp.origin });
  if (!res.ok) return NextResponse.json({ error: "We could not verify your passkey", code: `assertion_${res.reason}` }, { status: 401 });
  const { data: ok, error: cErr } = await ctx.admin.rpc("consume_wallet_challenge", { _user: ctx.user.id, _purpose: "link-wallet", _challenge: parsed.data.challenge });
  if (cErr || ok !== true) return NextResponse.json({ error: "That request expired. Try again.", code: "challenge_used" }, { status: 401 });
  const { error } = await ctx.admin.rpc("link_user_wallet", { _user: ctx.user.id, _wallet: row.wallet });
  if (error) { console.error("[wallet/link]", error.message); return NextResponse.json({ error: "Could not save your wallet" }, { status: 500 }); }
  return NextResponse.json({ wallet: row.wallet });
}
