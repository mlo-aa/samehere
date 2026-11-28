import { NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { createSupabaseServer } from "@/lib/supabase/server";
import { errorResponse, requestDomain, solanaReader } from "@/server/http";
import { OrgVerificationError } from "@/server/orgs";
import { supabaseNonceStore, verifyWalletOwnership } from "@/server/walletProof";

const Body = z.object({
  multisigRef: z.string().min(1).max(64),
  displayName: z.string().trim().min(1).max(80),
  wallet: z.string().min(1).max(64),
  proof: z.object({ nonce: z.string().min(1).max(200), signature: z.string().min(1).max(400) }),
});

// A member of the multisig joins an already registered organization as administrator.
export async function POST(request: Request) {
  const supabase = await createSupabaseServer();
  const admin = createSupabaseAdmin();
  if (!supabase || !admin) return NextResponse.json({ error: "Server is not configured" }, { status: 503 });
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in first" }, { status: 401 });
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const input = parsed.data;

  const reader = solanaReader();
  try {
    const { data: org } = await admin.from("organizations").select("id, multisig_ref").eq("chain", "solana").eq("multisig_ref", input.multisigRef).maybeSingle();
    if (!org) return NextResponse.json({ error: "No organization is registered for that multisig" }, { status: 404 });

    // The chain decides who may be an admin: the wallet must be a current member of the multisig.
    const cfg = await reader.getTreasuryConfig(org.multisig_ref).catch(() => null);
    if (!cfg) throw new OrgVerificationError("Could not read the multisig from the chain", "not_found");
    if (!cfg.members.includes(input.wallet)) throw new OrgVerificationError("Your wallet is not a member of this multisig", "not_a_member");

    await verifyWalletOwnership(reader, supabaseNonceStore(admin), {
      domain: requestDomain(request), userId: user.id, wallet: input.wallet, purpose: "claim-admin",
      nonce: input.proof.nonce, signature: input.proof.signature,
    });
    const { error } = await admin.rpc("claim_admin", { _user: user.id, _org: org.id, _display_name: input.displayName, _wallet: input.wallet });
    if (error) {
      const taken = error.code === "23505";
      return NextResponse.json({ error: taken ? "That wallet is already linked to another member" : "Could not join the organization" }, { status: taken ? 409 : 500 });
    }
    return NextResponse.json({ id: org.id }, { status: 200 });
  } catch (e) {
    return errorResponse(e);
  }
}
