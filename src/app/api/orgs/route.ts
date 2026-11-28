import { NextResponse } from "next/server";
import { z } from "zod";
import { getChainReader } from "@/chain/registry";
import { createSupabaseServer } from "@/lib/supabase/server";
import { SOLANA_RPC_URL } from "@/lib/supabase/env";
import { OrgVerificationError, verifyNewOrganization } from "@/server/orgs";

const Body = z.object({
  name: z.string().trim().min(1).max(80),
  displayName: z.string().trim().min(1).max(80),
  multisigRef: z.string().min(1).max(64),
  wallet: z.string().min(1).max(64),
  asset: z.object({ code: z.string().trim().min(1).max(12), id: z.string().min(1).max(64), decimals: z.number().int().min(0).max(18) }),
});

// Registers an organization for a multisig that already exists on-chain. Members, threshold and the
// deposit address come from the chain, never from the request body.
export async function POST(request: Request) {
  const supabase = await createSupabaseServer();
  if (!supabase) return NextResponse.json({ error: "Supabase is not configured" }, { status: 503 });
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in first" }, { status: 401 });

  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const input = parsed.data;

  const reader = getChainReader("solana", { solana: { rpcUrl: SOLANA_RPC_URL, cluster: "devnet" } });
  let verified;
  try {
    verified = await verifyNewOrganization(reader, input);
  } catch (e) {
    if (e instanceof OrgVerificationError) {
      const status = e.code === "not_a_member" ? 403 : e.code === "not_found" ? 404 : 422;
      return NextResponse.json({ error: e.message, code: e.code }, { status });
    }
    return NextResponse.json({ error: "Could not read the multisig from the chain" }, { status: 502 });
  }

  const { data, error } = await supabase.rpc("create_organization", {
    _name: input.name, _chain: "solana", _multisig_ref: input.multisigRef, _treasury_address: verified.treasuryAddress,
    _asset: input.asset, _threshold: verified.threshold, _display_name: input.displayName, _wallet: input.wallet,
  });
  if (error) {
    const dup = error.code === "23505";
    return NextResponse.json({ error: dup ? "This multisig is already registered" : error.message }, { status: dup ? 409 : 500 });
  }
  return NextResponse.json({ id: data }, { status: 201 });
}
