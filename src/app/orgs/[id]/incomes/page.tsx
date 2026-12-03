import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { fundSummary, type ExpenseRow, type IncomeRow } from "@/domain/liquidity";
import { formatUnits } from "@/domain/money";
import { formatUtc } from "@/lib/format";
import { getOrgContext } from "@/server/context";
import { HttpError, readerFor } from "@/server/http";
import EmptyState from "@/components/EmptyState";
import PageHeader from "@/components/ui/PageHeader";
import { getLocale, getT } from "@/i18n/server";
import { PageSkeleton } from "@/components/ui/Skeleton";
import AssignForm from "./AssignForm";
import CreateFundForm from "./CreateFundForm";
import LiveSync from "./LiveSync";

export default function IncomesPage(props: PageProps<"/orgs/[id]/incomes">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={props.params} />
    </Suspense>
  );
}


async function Content({ params }: { params: PageProps<"/orgs/[id]/incomes">["params"] }) {
  const { id } = await params;
  const t = await getT();
  const locale = await getLocale();
  const short = (a: string | null) => (a ? `${a.slice(0, 4)}…${a.slice(-4)}` : t("unknown sender"));
  let ctx;
  try {
    ctx = await getOrgContext(id);
  } catch (e) {
    if (e instanceof HttpError) notFound();
    throw e;
  }
  const { supabase, org, member } = ctx;
  const isAdmin = member.role === "admin";
  // Admins and readers see every request of the organization, so they can see how much of a fund is really free.
  // A requester only sees their own (RLS), so for them "free" would be wrong: they get the budget only.
  const seesAllRequests = member.role === "admin" || member.role === "lector";
  const [{ data: funds }, { data: incomes }, { data: expenseRows }] = await Promise.all([
    supabase.from("funds").select("id, name, description").eq("org_id", id).order("created_at"),
    supabase.from("incomes").select("id, fund_id, amount_units, from_address, payer_label, chain_signature, block_time, detected_at").eq("org_id", id)
      .order("block_time", { ascending: false, nullsFirst: false }),
    seesAllRequests ? supabase.from("expenses").select("fund_id, status, amount_units").eq("org_id", id) : Promise.resolve({ data: [] as { fund_id: string; status: string; amount_units: string }[] }),
  ]);
  const rows = incomes ?? [];
  const reader = readerFor(org.chain);
  const dec = org.asset.decimals;
  const money = (u: string) => `${formatUnits(u, dec)} ${org.asset.code} (devnet)`;
  const when = (iso: string) => formatUtc(iso, locale);
  const budgetRows: IncomeRow[] = rows.map((i) => ({ fundId: i.fund_id, amountUnits: i.amount_units }));
  const expenseLedger = (expenseRows ?? []).map((x) => ({ fundId: x.fund_id, status: x.status, amountUnits: x.amount_units })) as ExpenseRow[];
  const unassigned = rows.filter((i) => !i.fund_id);
  const fundName = new Map((funds ?? []).map((f) => [f.id, f.name]));

  const pct = (part: bigint, whole: bigint) => (whole > 0n ? Math.max(0, Math.min(100, Number((part * 100n) / whole))) : 0);

  return (
    <div className="page">
      <PageHeader
        title={t("Incomes and funds")}
        help={t("Money that arrives at the shared account shows up here. Assign each deposit to a fund so it can be spent, and see what is free in every fund.")}
        actions={<Link href={`/orgs/${id}/expenses#new-request`} className="btn btn-outline btn-sm">{t("New request")}</Link>}
      />
      <LiveSync orgId={id} />

      <section className="section-gap">
        <h2 className="label">{t("Unassigned incomes")} ({unassigned.length})</h2>
        {unassigned.length === 0 && <EmptyState title={t("Nothing waiting")}>{t("New deposits to the vault show up here within seconds, ready to be assigned to a fund.")}</EmptyState>}
        <div className="stagger flex flex-col gap-3">
          {unassigned.map((i) => (
            <div key={i.id} className="card card-pad flex flex-col gap-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="tabular text-2xl font-semibold tracking-tight">{money(i.amount_units)}</span>
                <a href={reader.explorerUrl("tx", i.chain_signature)} target="_blank" rel="noreferrer" className="link text-sm">{t("View on explorer")}</a>
              </div>
              <div className="text-sm text-ink-500">{t("From {sender}", { sender: short(i.from_address) })} · {when(i.block_time ?? i.detected_at)}</div>
              {isAdmin ? <AssignForm orgId={id} incomeId={i.id} funds={(funds ?? []).map((f) => ({ id: f.id, name: f.name }))} />
                : <p className="hint">{t("An administrator assigns this income to a fund.")}</p>}
            </div>
          ))}
        </div>
      </section>

      <section className="section-gap">
        <h2 className="label">{t("Funds")}</h2>
        {(funds ?? []).length === 0 && <EmptyState title={t("No funds yet")}>{isAdmin ? t("Create the first fund below, then assign a deposit to it.") : t("An administrator creates the funds.")}</EmptyState>}
        <div className="stagger flex flex-col gap-3">
          {(funds ?? []).map((f) => {
            const sum = fundSummary(budgetRows, expenseLedger, f.id);
            const cell = (label: string, value: bigint, strong = false) => (
              <div>
                <div className="label">{label}</div>
                <div className={`tabular ${strong ? "text-lg font-semibold" : "font-medium"}`}>{money(value.toString())}</div>
              </div>
            );
            return (
              <div key={f.id} className="card card-pad flex flex-col gap-4">
                <div>
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="text-lg font-semibold tracking-tight">{f.name}</span>
                    {seesAllRequests && <Link href={`/orgs/${id}/funds/${f.id}`} className="link text-sm">{t("Report")}</Link>}
                  </div>
                  {f.description && <div className="text-sm text-ink-500">{f.description}</div>}
                </div>
                {seesAllRequests && sum.budget > 0n && (
                  <div className="meter" role="img" aria-label={t("{pct} percent of the assigned money is paid or reserved", { pct: pct(sum.paid + sum.open, sum.budget) })}><span style={{ width: `${pct(sum.paid + sum.open, sum.budget)}%` }} /></div>
                )}
                <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                  {cell(t("Assigned"), sum.budget)}
                  {seesAllRequests ? (
                    <>
                      {cell(t("Paid"), sum.paid)}
                      {cell(t("Reserved by requests"), sum.open)}
                      {cell(t("Free"), sum.free, true)}
                    </>
                  ) : <p className="hint col-span-1 sm:col-span-3">{t("Paid and free amounts are shown to administrators and readers.")}</p>}
                </div>
                {seesAllRequests && sum.free < 0n && <p className="notice notice-warn">{t("This fund has more open requests than money assigned to it.")}</p>}
              </div>
            );
          })}
        </div>
        {isAdmin && <CreateFundForm orgId={id} />}
      </section>

      {rows.some((i) => i.fund_id) && (
        <section className="section-gap">
          <h2 className="label">{t("Assigned incomes")}</h2>
          <div className="stagger flex flex-col gap-2">
            {rows.filter((i) => i.fund_id).map((i) => (
              <div key={i.id} className="flex flex-wrap items-baseline justify-between gap-2 rounded-2xl border border-white bg-sky-100 p-3 text-sm">
                <span>{t("{amount} from {from} to {fund}", { amount: money(i.amount_units), from: i.payer_label ?? short(i.from_address), fund: fundName.get(i.fund_id as string) ?? "" })}</span>
                <a href={reader.explorerUrl("tx", i.chain_signature)} target="_blank" rel="noreferrer" className="link">{t("Explorer")}</a>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
