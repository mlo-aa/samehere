import type { SupabaseClient, User } from "@supabase/supabase-js";
import type { TreasuryRef } from "@/chain/port";
import { DEFAULT_TEAM, type DeclaredTeam } from "@/domain/readiness";
import { createSupabaseServer } from "@/lib/supabase/server";
import { assertOnChainAdmin, type MemberRow } from "./auth";
import { HttpError, readerFor } from "./http";
import type { ExpenseRec, Ledger } from "./proposals";

export interface OrgRow {
  id: string; name: string; chain: "solana" | "stellar"; multisig_ref: string; treasury_address: string;
  asset: { code: string; id: string; decimals: number }; threshold: number; reserve_units: string;
  /** The team the organization promises (migration 0005). Absent before that migration: organizations were always 2 of 3. */
  declared_threshold?: number | null; declared_members?: number | null;
  /** The optional profile (migration 0008). Absent before that migration: the app then shows initials. */
  description?: string | null; logo_path?: string | null;
  /** The public transparency page (migration 0010): /c/<slug> exists only while public_page is true. */
  slug?: string | null; public_page?: boolean; links?: { url: string }[];
}

export const declaredTeamOf = (org: Pick<OrgRow, "declared_threshold" | "declared_members">): DeclaredTeam =>
  ({ threshold: org.declared_threshold ?? DEFAULT_TEAM.threshold, members: org.declared_members ?? DEFAULT_TEAM.members });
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
  await assertOnChainAdmin(readerFor(ctx.org.chain), ctx.org, ctx.member);
  return ctx;
}

/** The expense (as the server needs it) and its proposal, read with the user's session (RLS decides what they can see). */
export async function loadExpense(ctx: OrgContext, expenseId: string): Promise<{ expense: ExpenseRec; proposal: { chainRef: string; status: string } | null }> {
  const { data: e } = await ctx.supabase.from("expenses").select("id, fund_id, status, amount_units, payout_address, receipt_sha256").eq("id", expenseId).eq("org_id", ctx.org.id).maybeSingle();
  if (!e) throw new HttpError(404, "Request not found");
  const { data: p } = await ctx.supabase.from("proposals").select("chain_ref, status").eq("expense_id", expenseId).maybeSingle();
  return {
    expense: { id: e.id, fundId: e.fund_id, status: e.status, amountUnits: e.amount_units, payoutAddress: e.payout_address, receiptSha256: e.receipt_sha256 },
    proposal: p ? { chainRef: p.chain_ref, status: p.status } : null,
  };
}

/** Organization-wide figures for the liquidity check. Only meaningful for admins, who can read all of it. */
export async function loadLedger(ctx: OrgContext): Promise<Ledger> {
  const [{ data: incomes }, { data: expenses }] = await Promise.all([
    ctx.supabase.from("incomes").select("fund_id, amount_units").eq("org_id", ctx.org.id),
    ctx.supabase.from("expenses").select("fund_id, status, amount_units").eq("org_id", ctx.org.id),
  ]);
  return {
    incomes: (incomes ?? []).map((i) => ({ fundId: i.fund_id, amountUnits: i.amount_units })),
    expenses: (expenses ?? []).map((x) => ({ fundId: x.fund_id, status: x.status, amountUnits: x.amount_units })),
    reserveUnits: ctx.org.reserve_units,
  };
}
