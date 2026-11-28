import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ExpenseStatus } from "@/domain/expense";
import { formatUnits } from "@/domain/money";
import { StatusChip } from "@/components/BrandShapes";
import EmptyState from "@/components/EmptyState";
import { getOrgContext } from "@/server/context";
import { HttpError } from "@/server/http";
import NewExpenseForm from "./NewExpenseForm";

export default function ExpensesPage(props: PageProps<"/orgs/[id]/expenses">) {
  return (
    <Suspense fallback={<p className="p-6 text-sm text-ink-500">Loading...</p>}>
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
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5 p-6">
      <Link href={`/orgs/${id}`} className="font-mono text-xs uppercase tracking-widest text-ink-500">Back to {org.name}</Link>
      <h1 className="text-4xl font-semibold tracking-tighter">Spending requests</h1>
      {member.role === "solicitante" && <p className="text-sm text-ink-500">You see your own requests.</p>}

      {canRequest && ((funds ?? []).length > 0
        ? <NewExpenseForm orgId={id} funds={(funds ?? []).map((f) => ({ id: f.id, name: f.name }))} decimals={org.asset.decimals} assetCode={org.asset.code} />
        : <EmptyState title="No funds yet" action={<Link href={`/orgs/${id}/incomes`} className="rounded-full bg-lime px-5 py-3 font-medium text-ink">Go to funds</Link>}>A request needs a fund to be paid from. An administrator creates one in Incomes and funds.</EmptyState>)}

      <section className="flex flex-col gap-3">
        {(expenses ?? []).length === 0 && <EmptyState title="No requests yet">When someone asks for money for the community, it shows up here with its receipt.</EmptyState>}
        {(expenses ?? []).map((e) => {
          const mismatch = (e.ai_extraction as { amount_matches_request?: boolean } | null)?.amount_matches_request === false;
          return (
            <Link key={e.id} href={`/orgs/${id}/expenses/${e.id}`} className="flex flex-col gap-2 rounded-3xl border border-stone bg-off p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="font-medium">{e.concept}</span>
                <span className="text-lg font-semibold tracking-tight">{money(e.amount_units)}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <StatusChip status={e.status as ExpenseStatus} />
                <span className="text-ink-500">{fundName.get(e.fund_id)} · {e.category ?? "no category"}</span>
                {!e.receipt_sha256 && <span className="rounded-full bg-lime-200 px-3 py-1">Receipt missing</span>}
                {mismatch && <span className="rounded-full bg-lime-200 px-3 py-1">Receipt amount differs</span>}
              </div>
            </Link>
          );
        })}
      </section>
    </div>
  );
}
