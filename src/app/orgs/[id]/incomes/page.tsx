import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { fundSummary, type ExpenseRow, type IncomeRow } from "@/domain/liquidity";
import { formatUnits } from "@/domain/money";
import { getOrgContext } from "@/server/context";
import { HttpError, solanaReader } from "@/server/http";
import EmptyState from "@/components/EmptyState";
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

const short = (a: string | null) => (a ? `${a.slice(0, 4)}…${a.slice(-4)}` : "unknown sender");

async function Content({ params }: { params: PageProps<"/orgs/[id]/incomes">["params"] }) {
  const { id } = await params;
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
  const reader = solanaReader();
  const dec = org.asset.decimals;
  const money = (u: string) => `${formatUnits(u, dec)} ${org.asset.code} (devnet)`;
  const budgetRows: IncomeRow[] = rows.map((i) => ({ fundId: i.fund_id, amountUnits: i.amount_units }));
  const expenseLedger = (expenseRows ?? []).map((x) => ({ fundId: x.fund_id, status: x.status, amountUnits: x.amount_units })) as ExpenseRow[];
  const unassigned = rows.filter((i) => !i.fund_id);
  const fundName = new Map((funds ?? []).map((f) => [f.id, f.name]));

  const pct = (part: bigint, whole: bigint) => (whole > 0n ? Math.max(0, Math.min(100, Number((part * 100n) / whole))) : 0);

  return (
    <div className="page">
      <Link href={`/orgs/${id}`} className="back-link">Back to {org.name}</Link>
      <h1 className="page-title">Incomes and funds</h1>
      <LiveSync orgId={id} />

      <section className="section-gap">
        <h2 className="label">Unassigned incomes ({unassigned.length})</h2>
        {unassigned.length === 0 && <EmptyState title="Nothing waiting">New deposits to the vault show up here within seconds, ready to be assigned to a fund.</EmptyState>}
        <div className="stagger flex flex-col gap-3">
          {unassigned.map((i) => (
            <div key={i.id} className="card card-pad flex flex-col gap-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="tabular text-2xl font-semibold tracking-tight">{money(i.amount_units)}</span>
                <a href={reader.explorerUrl("tx", i.chain_signature)} target="_blank" rel="noreferrer" className="link text-sm">View on explorer</a>
              </div>
              <div className="text-sm text-ink-500">From {short(i.from_address)} · {new Date(i.block_time ?? i.detected_at).toLocaleString()}</div>
              {isAdmin ? <AssignForm orgId={id} incomeId={i.id} funds={(funds ?? []).map((f) => ({ id: f.id, name: f.name }))} />
                : <p className="hint">An administrator assigns this income to a fund.</p>}
            </div>
          ))}
        </div>
      </section>

      <section className="section-gap">
        <h2 className="label">Funds</h2>
        {(funds ?? []).length === 0 && <EmptyState title="No funds yet">{isAdmin ? "Create the first fund below, then assign a deposit to it." : "An administrator creates the funds."}</EmptyState>}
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
                    {seesAllRequests && <Link href={`/orgs/${id}/funds/${f.id}`} className="link text-sm">Report</Link>}
                  </div>
                  {f.description && <div className="text-sm text-ink-500">{f.description}</div>}
                </div>
                {seesAllRequests && sum.budget > 0n && (
                  <div className="meter" role="img" aria-label={`${pct(sum.paid + sum.open, sum.budget)} percent of the assigned money is paid or reserved`}><span style={{ width: `${pct(sum.paid + sum.open, sum.budget)}%` }} /></div>
                )}
                <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                  {cell("Assigned", sum.budget)}
                  {seesAllRequests ? (
                    <>
                      {cell("Paid", sum.paid)}
                      {cell("Reserved by requests", sum.open)}
                      {cell("Free", sum.free, true)}
                    </>
                  ) : <p className="hint col-span-1 sm:col-span-3">Paid and free amounts are shown to administrators and readers.</p>}
                </div>
                {seesAllRequests && sum.free < 0n && <p className="notice notice-warn">This fund has more open requests than money assigned to it.</p>}
              </div>
            );
          })}
        </div>
        {isAdmin && <CreateFundForm orgId={id} />}
      </section>

      {rows.some((i) => i.fund_id) && (
        <section className="section-gap">
          <h2 className="label">Assigned incomes</h2>
          <div className="stagger flex flex-col gap-2">
            {rows.filter((i) => i.fund_id).map((i) => (
              <div key={i.id} className="flex flex-wrap items-baseline justify-between gap-2 rounded-2xl border border-white bg-sky-100 p-3 text-sm">
                <span><b className="tabular">{money(i.amount_units)}</b> from {i.payer_label ?? short(i.from_address)} to {fundName.get(i.fund_id as string)}</span>
                <a href={reader.explorerUrl("tx", i.chain_signature)} target="_blank" rel="noreferrer" className="link">Explorer</a>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
