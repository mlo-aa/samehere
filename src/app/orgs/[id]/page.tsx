import { Suspense } from "react";
import { notFound } from "next/navigation";
import type { ProposalState } from "@/chain/port";
import { PageSkeleton } from "@/components/ui/Skeleton";
import { OPEN_STATUSES, type ExpenseStatus } from "@/domain/expense";
import { formatUnits } from "@/domain/money";
import { countByStatus, EVENT_LABEL, orgTotals } from "@/domain/overview";
import { getLocale, getT } from "@/i18n/server";
import { formatUtc } from "@/lib/format";
import OverviewView from "./OverviewView";
import { getOrgContext, treasuryOf } from "@/server/context";
import { HttpError, solanaReader } from "@/server/http";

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

  const [{ data: members }, { data: funds }, { data: incomes }, { data: expenses }, { data: events }] = await Promise.all([
    supabase.from("members").select("user_id, display_name, wallet").eq("org_id", id),
    supabase.from("funds").select("id").eq("org_id", id),
    supabase.from("incomes").select("fund_id, amount_units").eq("org_id", id),
    supabase.from("expenses").select("id, fund_id, concept, amount_units, status, created_at").eq("org_id", id).order("created_at", { ascending: false }).limit(500),
    supabase.from("events").select("id, type, created_at").eq("org_id", id).order("created_at", { ascending: false }).limit(8),
  ]);

  const money = (u: bigint | string) => `${formatUnits(u, org.asset.decimals)} ${org.asset.code} (devnet)`;
  const rows = (expenses ?? []).map((e) => ({ ...e, status: e.status as ExpenseStatus }));
  const totals = orgTotals((incomes ?? []).map((i) => ({ fundId: i.fund_id, amountUnits: i.amount_units })), rows.map((e) => ({ fundId: e.fund_id, status: e.status, amountUnits: e.amount_units })), (funds ?? []).map((f) => f.id));
  const counts = countByStatus(rows);

  // Read from the chain (read only): who the signers are and which open proposals still wait for THIS admin's vote.
  const reader = solanaReader();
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
  const reader2 = solanaReader();
  return (
    <OverviewView
      t={t}
      view={{
        id, orgName: org.name, assetCode: org.asset.code, role: member.role, isAdmin, seesAll, canRequest: isAdmin || member.role === "solicitante",
        multisigUrl: reader2.explorerUrl("address", org.multisig_ref), vaultUrl: reader2.explorerUrl("address", org.treasury_address), vaultAddress: org.treasury_address,
        chain: chain ? { threshold: chain.threshold, members: chain.members.map((w) => ({ wallet: w, name: (members ?? []).find((m) => m.wallet === w)?.display_name })) } : null,
        verifiedAdmin, waitingOnMe: waitingOnMe === null ? null : waitingOnMe.length,
        money: { free: money(totals.free), reserved: money(totals.reserved), paid: money(totals.paid), received: money(totals.received), unassigned: money(totals.unassigned), hasUnassigned: totals.unassigned > 0n },
        counts, fresh: (incomes ?? []).length === 0 || (funds ?? []).length === 0,
        attention: attention.map((a) => ({ ...a, statusLabel: statusLabel[a.status] })),
        events: (events ?? []).map((e) => ({ id: e.id as string, label: EVENT_LABEL[e.type] ? t(EVENT_LABEL[e.type]) : e.type, when: formatUtc(e.created_at, locale) })),
      }}
    />
  );
}
