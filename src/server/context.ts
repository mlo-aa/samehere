import type { SupabaseClient, User } from "@supabase/supabase-js";
import type { TreasuryRef } from "@/chain/port";
import { createSupabaseServer } from "@/lib/supabase/server";
import { assertOnChainAdmin, type MemberRow } from "./auth";
import { HttpError, solanaReader } from "./http";

export interface OrgRow {
  id: string; name: string; chain: "solana" | "stellar"; multisig_ref: string; treasury_address: string;
  asset: { code: string; id: string; decimals: number }; threshold: number; reserve_units: string;
}
export interface OrgContext { supabase: SupabaseClient; user: User; org: OrgRow; member: MemberRow & { id: string } }

export const treasuryOf = (org: OrgRow): TreasuryRef => ({
  chain: org.chain, multisigRef: org.multisig_ref, treasuryAddress: org.treasury_address, asset: org.asset, threshold: org.threshold, members: [],
});

/** Signed-in user + the organization + their member row. RLS means a non-member simply gets "not found". */
export async function getOrgContext(orgId: string): Promise<OrgContext> {
  const supabase = await createSupabaseServer();
  if (!supabase) throw new HttpError(503, "Server is not configured");
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new HttpError(401, "Sign in first");
  const { data: org } = await supabase.from("organizations").select("*").eq("id", orgId).maybeSingle();
  if (!org) throw new HttpError(404, "Organization not found");
  const { data: member } = await supabase.from("members").select("id, role, wallet, wallet_verified_at").eq("org_id", orgId).eq("user_id", user.id).maybeSingle();
  if (!member) throw new HttpError(404, "Organization not found");
  return { supabase, user, org: org as OrgRow, member };
}

/** Same as getOrgContext, and additionally re-checks on the CHAIN that the admin's proven wallet is still a multisig member. */
export async function getAdminContext(orgId: string): Promise<OrgContext> {
  const ctx = await getOrgContext(orgId);
  await assertOnChainAdmin(solanaReader(), ctx.org, ctx.member);
  return ctx;
}
