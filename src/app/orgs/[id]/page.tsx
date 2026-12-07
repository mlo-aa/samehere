import { Suspense } from "react";
import { notFound } from "next/navigation";
import type { ProposalState } from "@/chain/port";
import { PageSkeleton } from "@/components/ui/Skeleton";
import { OPEN_STATUSES, type ExpenseStatus } from "@/domain/expense";
import { formatUnits } from "@/domain/money";
import { countByStatus, EVENT_LABEL, orgTotals } from "@/domain/overview";
import { getLocale, getT } from "@/i18n/server";
import { formatUtc } from "@/lib/format";
import { fetchAllRows } from "@/lib/paginate";
import OverviewView from "./OverviewView";
import TeamStatus from "@/components/TeamStatus";
import { logoUrlOf } from "@/domain/orgProfile";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { getSupabaseEnv } from "@/lib/supabase/env";
import { declaredTeamOf } from "@/server/context";
import { getOrgContext, treasuryOf } from "@/server/context";
import { HttpError, readerFor } from "@/server/http";

export default function OrgPage(props: PageProps<"/orgs/[id]">) {
  return <Suspense fallback={<PageSkeleton />}><OrgContent params={props.params} /></Suspense>;
}

async function OrgContent({ params }: { params: PageProps<"/orgs/[id]">["params"] }) {
  const { id } = await params;
  const t = await getT();
  const locale = await getLocale();
  let ctx;
  try { ctx = await getOrgContext(id); } catch (e) { if (e instanceof HttpError) notFound(); throw e; }
  const { supabase, org, member } = ctx;
  const isAdmin = member.role === "admin";
  const seesAll = isAdmin || member.role === "lector"; // a requester only sees their own requests (RLS), so no balances for them

  // Figures use EVERY row (paged, only the columns they need); only the lists below are limited.
  const [{ data: members }, { data: funds }, allIncomes, allExpenses, { data: openRows }, { data: events }] = await Promise.all([
    supabase.from("members").select("user_id, display_name, wallet").eq("org_id", id),
    supabase.from("funds").select("id").eq("org_id", id),
    fetchAllRows((from, to) => supabase.from("incomes").select("fund_id, amount_units").eq("org_id", id).order("id").range(from, to)),
    fetchAllRows((from, to) => supabase.from("expenses").select("fund_id, status, amount_units").eq("org_id", id).order("id").range(from, to)),
    supabase.from("expenses").select("id, fund_id, concept, amount_units, status, created_at").eq("org_id", id).in("status", ["solicitado", "propuesto", "aprobado"]).order("created_at", { ascending: false }).limit(100),
    supabase.from("events").select("id, type, created_at").eq("org_id", id).order("created_at", { ascending: false }).limit(8),
  ]);

  const money = (u: bigint | string) => `${formatUnits(u, org.asset.decimals)} ${org.asset.code}`;
  const rows = (openRows ?? []).map((e) => ({ ...e, status: e.status as ExpenseStatus })); // the attention list: open requests only, newest first
  const ledger = allExpenses.map((e) => ({ fundId: e.fund_id as string, status: e.status as ExpenseStatus, amountUnits: e.amount_units as string }));
  const totals = orgTotals(allIncomes.map((i) => ({ fundId: i.fund_id as string | null, amountUnits: i.amount_units as string })), ledger, (funds ?? []).map((f) => f.id));
  const counts = countByStatus(ledger);

  // Read from the chain (read only): who the signers are and which open proposals still wait for THIS admin's vote.
  const reader = readerFor(org.chain);
  let chain: Awaited<ReturnType<typeof reader.getTreasuryConfig>> | null = null;
  try { chain = await reader.getTreasuryConfig(org.multisig_ref); } catch { chain = null; }
  const mine = (members ?? []).find((m) => m.user_id === ctx.user.id);
  const verifiedAdmin = !!(chain && isAdmin && mine?.wallet && chain.members.includes(mine.wallet));
  const proposed = rows.filter((e) => e.status === "propuesto").slice(0, 8);
  let waitingOnMe: string[] | null = null; // expense ids; null = could not be checked
  if (verifiedAdmin && proposed.length > 0) {
    const { data: props } = await supabase.from("proposals").select("expense_id, chain_ref").in("expense_id", proposed.map((e) => e.id));
    const treasury = treasuryOf(org);
    const states = await Promise.allSettled((props ?? []).map(async (p) => ({ expense: p.expense_id as string, state: await reader.getProposalState(treasury, { chainRef: p.chain_ref }) as ProposalState })));
    waitingOnMe = states.flatMap((r) => (r.status === "fulfilled" && r.value.state.status === "activa" && !r.value.state.approvals.includes(mine!.wallet!) && !r.value.state.rejections.includes(mine!.wallet!) ? [r.value.expense] : []));
    if (states.some((r) => r.status === "rejected")) waitingOnMe = waitingOnMe.length > 0 ? waitingOnMe : null;
  } else if (verifiedAdmin) waitingOnMe = [];

  const toReview = rows.filter((e) => e.status === "solicitado");
  const ready = rows.filter((e) => e.status === "aprobado");
  const byId = new Map(rows.map((e) => [e.id, e]));
  const attention: { key: string; to: string; title: string; meta: string; cta: string; status: ExpenseStatus }[] = [
    ...(waitingOnMe ?? []).flatMap((eid) => { const e = byId.get(eid); return e ? [{ key: `v${eid}`, to: `/orgs/${id}/expenses/${eid}`, title: e.concept, meta: money(e.amount_units), cta: t("Approve"), status: e.status }] : []; }),
    ...(isAdmin ? ready.map((e) => ({ key: `x${e.id}`, to: `/orgs/${id}/expenses/${e.id}`, title: e.concept, meta: money(e.amount_units), cta: t("Execute"), status: e.status })) : []),
    ...(isAdmin ? toReview.slice(0, 6).map((e) => ({ key: `r${e.id}`, to: `/orgs/${id}/expenses/${e.id}`, title: e.concept, meta: money(e.amount_units), cta: t("Review"), status: e.status })) : []),
    ...(!seesAll ? rows.filter((e) => (OPEN_STATUSES as readonly string[]).includes(e.status)).slice(0, 6).map((e) => ({ key: `m${e.id}`, to: `/orgs/${id}/expenses/${e.id}`, title: e.concept, meta: money(e.amount_units), cta: t("Open"), status: e.status })) : []),
  ];
  const statusLabel: Record<ExpenseStatus, string> = { solicitado: t("Requested"), propuesto: t("Awaiting approvals"), aprobado: t("Approved · ready to pay"), pagado: t("Paid · verified on-chain"), rechazado: t("Rejected") };
  const reader2 = readerFor(org.chain);
  // A new admin (after a rotation) has no member row with their wallet yet: label them with the email of the invitation that carries it.
  const inviteLabels = new Map<string, string>();
  const adminDb = createSupabaseAdmin();
  if (adminDb && chain) {
    const { data: inv } = await adminDb.from("admin_invites").select("wallet, email").eq("org_id", id).not("wallet", "is", null);
    for (const i of inv ?? []) if (i.wallet && i.email) inviteLabels.set(i.wallet as string, i.email as string);
  }
  return (
    <OverviewView
      t={t}
      banner={<TeamStatus t={t} orgId={id} isAdmin={isAdmin} declared={declaredTeamOf(org)} chain={chain ? { members: chain.members.length, threshold: chain.threshold } : null} profileMissing={!org.logo_path && !org.description} />}
      view={{
        id, orgName: org.name, logoUrl: logoUrlOf(getSupabaseEnv()?.url, org.logo_path), description: org.description ?? null, assetCode: org.asset.code, role: member.role, isAdmin, seesAll, canRequest: isAdmin || member.role === "solicitante",
        multisigUrl: reader2.explorerUrl("address", org.multisig_ref), vaultUrl: reader2.explorerUrl("address", org.treasury_address), vaultAddress: org.treasury_address,
        chain: chain ? { threshold: chain.threshold, members: chain.members.map((w) => ({ wallet: w, name: (members ?? []).find((m) => m.wallet === w)?.display_name ?? inviteLabels.get(w) })) } : null,
        verifiedAdmin, waitingOnMe: waitingOnMe === null ? null : waitingOnMe.length,
        money: { free: money(totals.free), reserved: money(totals.reserved), paid: money(totals.paid), received: money(totals.received), unassigned: money(totals.unassigned), hasUnassigned: totals.unassigned > 0n },
        counts, fresh: allIncomes.length === 0 || (funds ?? []).length === 0,
        attention: attention.map((a) => ({ ...a, statusLabel: statusLabel[a.status] })),
        events: (events ?? []).map((e) => ({ id: e.id as string, label: EVENT_LABEL[e.type] ? t(EVENT_LABEL[e.type]) : e.type, when: formatUtc(e.created_at, locale) })),
      }}
    />
  );
}
