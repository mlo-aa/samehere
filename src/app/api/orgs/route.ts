import { NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { createSupabaseServer } from "@/lib/supabase/server";
import { errorResponse, readerFor, requestDomain } from "@/server/http";
import { verifyNewOrganization } from "@/server/orgs";
import { supabaseNonceStore, verifyWalletOwnership } from "@/server/walletProof";

const Body = z.object({
  name: z.string().trim().min(1).max(80),
  displayName: z.string().trim().min(1).max(80),
  multisigRef: z.string().min(1).max(64),
  wallet: z.string().min(1).max(64),
  asset: z.object({ code: z.string().trim().min(1).max(12), id: z.string().min(1).max(64), decimals: z.number().int().min(0).max(18) }),
  team: z.enum(["full", "later"]).default("full"),
  chain: z.enum(["solana", "stellar"]).default("solana"),
  proof: z.object({ nonce: z.string().min(1).max(200), signature: z.string().min(1).max(400) }),
});

// Registers an organization for a multisig that already exists on-chain. Two independent checks must pass:
//  1. the wallet is a member of the multisig ON THE CHAIN (members/threshold/vault come from the chain, not the body);
//  2. the user proved control of that wallet by signing a one-time challenge.
// Only then does the server call the service-role function that creates the organization and its first admin.
export async function POST(request: Request) {
  const supabase = await createSupabaseServer();
  const admin = createSupabaseAdmin();
  if (!supabase || !admin) return NextResponse.json({ error: "Server is not configured" }, { status: 503 });
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in first" }, { status: 401 });

  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const input = parsed.data;

  const reader = readerFor(input.chain);
  try {
    // Read-only chain check first: if the multisig is not readable yet, the one-time nonce is not burnt and the client can retry.
    const verified = await verifyNewOrganization(reader, { ...input, chain: input.chain });
    await verifyWalletOwnership(reader, supabaseNonceStore(admin), {
      domain: requestDomain(request), userId: user.id, wallet: input.wallet, purpose: "register-organization",
      nonce: input.proof.nonce, signature: input.proof.signature,
    });

    const { data, error } = await admin.rpc("create_organization", {
      _user: user.id, _name: input.name, _chain: input.chain, _multisig_ref: input.multisigRef, _treasury_address: verified.treasuryAddress,
      _asset: input.asset, _threshold: verified.threshold, _display_name: input.displayName, _wallet: input.wallet,
    });
    if (error) {
      const dup = error.code === "23505";
      return NextResponse.json({ error: dup ? "This multisig is already registered. Ask an administrator, or use 'Join as admin'." : "Could not create the organization" }, { status: dup ? 409 : 500 });
    }
    return NextResponse.json({ id: data }, { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}
