import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { fundSummary, type ExpenseRow, type IncomeRow } from "@/domain/liquidity";
import { formatUnits } from "@/domain/money";
import { getOrgContext } from "@/server/context";
import { HttpError, solanaReader } from "@/server/http";
import EmptyState from "@/components/EmptyState";
import AssignForm from "./AssignForm";
import CreateFundForm from "./CreateFundForm";
import LiveSync from "./LiveSync";

export default function IncomesPage(props: PageProps<"/orgs/[id]/incomes">) {
  return (
    <Suspense fallback={<p className="p-6 text-sm text-ink-500">Loading...</p>}>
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

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5 p-6">
      <Link href={`/orgs/${id}`} className="font-mono text-xs uppercase tracking-widest text-ink-500">Back to {org.name}</Link>
      <h1 className="text-4xl font-semibold tracking-tighter">Incomes and funds</h1>
      <LiveSync orgId={id} />

      <section className="flex flex-col gap-3">
        <h2 className="font-mono text-xs uppercase tracking-widest text-ink-500">Unassigned incomes ({unassigned.length})</h2>
        {unassigned.length === 0 && <EmptyState title="Nothing waiting">New deposits to the vault show up here within seconds, ready to be assigned to a fund.</EmptyState>}
        {unassigned.map((i) => (
          <div key={i.id} className="flex flex-col gap-3 rounded-3xl border border-stone bg-off p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-2xl font-semibold tracking-tight">{money(i.amount_units)}</span>
              <a href={reader.explorerUrl("tx", i.chain_signature)} target="_blank" rel="noreferrer" className="text-sm text-ocean underline">View on explorer</a>
            </div>
            <div className="text-sm text-ink-500">From {short(i.from_address)} · {new Date(i.block_time ?? i.detected_at).toLocaleString()}</div>
            {isAdmin ? <AssignForm orgId={id} incomeId={i.id} funds={(funds ?? []).map((f) => ({ id: f.id, name: f.name }))} />
              : <p className="text-xs text-ink-500">An administrator assigns this income to a fund.</p>}
          </div>
        ))}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="font-mono text-xs uppercase tracking-widest text-ink-500">Funds</h2>
        {(funds ?? []).length === 0 && <EmptyState title="No funds yet">{isAdmin ? "Create the first fund below, then assign a deposit to it." : "An administrator creates the funds."}</EmptyState>}
        {(funds ?? []).map((f) => {
          const sum = fundSummary(budgetRows, expenseLedger, f.id);
          const cell = (label: string, value: bigint, strong = false) => (
            <div>
              <div className="font-mono text-xs uppercase tracking-widest text-ink-500">{label}</div>
              <div className={strong ? "text-lg font-semibold" : "font-medium"}>{money(value.toString())}</div>
            </div>
          );
          return (
            <div key={f.id} className="flex flex-col gap-3 rounded-3xl border border-stone bg-off p-4">
              <div>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="font-medium">{f.name}</span>
                  {seesAllRequests && <Link href={`/orgs/${id}/funds/${f.id}`} className="text-sm text-ocean underline">Report</Link>}
                </div>
                {f.description && <div className="text-sm text-ink-500">{f.description}</div>}
              </div>
              <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                {cell("Assigned", sum.budget)}
                {seesAllRequests ? (
                  <>
                    {cell("Paid", sum.paid)}
                    {cell("Reserved by requests", sum.open)}
                    {cell("Free", sum.free, true)}
                  </>
                ) : <p className="col-span-1 text-xs text-ink-500 sm:col-span-3">Paid and free amounts are shown to administrators and readers.</p>}
              </div>
              {seesAllRequests && sum.free < 0n && <p className="rounded-2xl bg-lime-200 p-2 text-xs">This fund has more open requests than money assigned to it.</p>}
            </div>
          );
        })}
        {isAdmin && <CreateFundForm orgId={id} />}
      </section>

      {rows.some((i) => i.fund_id) && (
        <section className="flex flex-col gap-2">
          <h2 className="font-mono text-xs uppercase tracking-widest text-ink-500">Assigned incomes</h2>
          {rows.filter((i) => i.fund_id).map((i) => (
            <div key={i.id} className="flex flex-wrap items-baseline justify-between gap-2 rounded-2xl bg-sky-100 p-3 text-sm">
              <span><b>{money(i.amount_units)}</b> from {i.payer_label ?? short(i.from_address)} to {fundName.get(i.fund_id as string)}</span>
              <a href={reader.explorerUrl("tx", i.chain_signature)} target="_blank" rel="noreferrer" className="text-ocean underline">Explorer</a>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
