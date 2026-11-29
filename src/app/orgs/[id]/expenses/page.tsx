import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ExpenseStatus } from "@/domain/expense";
import { formatUnits } from "@/domain/money";
import { StatusChip } from "@/components/BrandShapes";
import EmptyState from "@/components/EmptyState";
import { PageSkeleton } from "@/components/ui/Skeleton";
import { getOrgContext } from "@/server/context";
import { HttpError } from "@/server/http";
import NewExpenseForm from "./NewExpenseForm";

export default function ExpensesPage(props: PageProps<"/orgs/[id]/expenses">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={props.params} />
    </Suspense>
  );
}

async function Content({ params }: { params: PageProps<"/orgs/[id]/expenses">["params"] }) {
  const { id } = await params;
  let ctx;
  try {
    ctx = await getOrgContext(id);
  } catch (e) {
    if (e instanceof HttpError) notFound();
    throw e;
  }
  const { supabase, org, member } = ctx;
  const [{ data: funds }, { data: expenses }] = await Promise.all([
    supabase.from("funds").select("id, name").eq("org_id", id).order("created_at"),
    supabase.from("expenses").select("id, fund_id, concept, amount_units, status, category, receipt_sha256, ai_extraction, created_at").eq("org_id", id).order("created_at", { ascending: false }),
  ]);
  const fundName = new Map((funds ?? []).map((f) => [f.id, f.name]));
  const money = (u: string) => `${formatUnits(u, org.asset.decimals)} ${org.asset.code} (devnet)`;
  const canRequest = member.role === "admin" || member.role === "solicitante";

  return (
    <div className="page">
      <Link href={`/orgs/${id}`} className="back-link">Back to {org.name}</Link>
      <h1 className="page-title">Spending requests</h1>
      {member.role === "solicitante" && <p className="hint !text-sm">You see your own requests.</p>}

      {canRequest && ((funds ?? []).length > 0
        ? <NewExpenseForm orgId={id} funds={(funds ?? []).map((f) => ({ id: f.id, name: f.name }))} decimals={org.asset.decimals} assetCode={org.asset.code} />
        : <EmptyState title="No funds yet" action={<Link href={`/orgs/${id}/incomes`} className="btn btn-primary">Go to funds</Link>}>A request needs a fund to be paid from. An administrator creates one in Incomes and funds.</EmptyState>)}

      <section className="section-gap">
        <h2 className="label">Requests ({(expenses ?? []).length})</h2>
        {(expenses ?? []).length === 0 && <EmptyState title="No requests yet">When someone asks for money for the community, it shows up here with its receipt.</EmptyState>}
        <div className="stagger flex flex-col gap-3">
          {(expenses ?? []).map((e) => {
            const mismatch = (e.ai_extraction as { amount_matches_request?: boolean } | null)?.amount_matches_request === false;
            return (
              <Link key={e.id} href={`/orgs/${id}/expenses/${e.id}`} className="card card-link card-pad group flex flex-col gap-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="font-semibold tracking-tight">{e.concept}</span>
                  <span className="tabular text-lg font-semibold tracking-tight">{money(e.amount_units)}</span>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <StatusChip status={e.status as ExpenseStatus} />
                  <span className="text-ink-500">{fundName.get(e.fund_id)} · {e.category ?? "no category"}</span>
                  {!e.receipt_sha256 && <span className="chip chip-warn">Receipt missing</span>}
                  {mismatch && <span className="chip chip-warn">Receipt amount differs</span>}
                  <span aria-hidden="true" className="ml-auto text-ink-500 transition-transform duration-300 group-hover:translate-x-1">&rarr;</span>
                </div>
              </Link>
            );
          })}
        </div>
      </section>
    </div>
  );
}
