import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ExpenseStatus } from "@/domain/expense";
import { formatUnits } from "@/domain/money";
import { StatusChip } from "@/components/BrandShapes";
import { PageSkeleton } from "@/components/ui/Skeleton";
import type { ProposalState } from "@/chain/port";
import { getOrgContext, treasuryOf } from "@/server/context";
import { HttpError, solanaReader } from "@/server/http";
import ExpenseActions from "./ExpenseActions";

export default function ExpensePage(props: PageProps<"/orgs/[id]/expenses/[eid]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={props.params} />
    </Suspense>
  );
}

async function Content({ params }: { params: PageProps<"/orgs/[id]/expenses/[eid]">["params"] }) {
  const { id, eid } = await params;
  let ctx;
  try {
    ctx = await getOrgContext(id);
  } catch (e) {
    if (e instanceof HttpError) notFound();
    throw e;
  }
  const { supabase, org } = ctx;
  const { data: e } = await supabase.from("expenses").select("*").eq("id", eid).eq("org_id", id).maybeSingle();
  if (!e) notFound();
  const { data: fund } = await supabase.from("funds").select("name").eq("id", e.fund_id).maybeSingle();
  // A short-lived link to the private file, created with the viewer's own session (storage RLS applies).
  const signed = e.receipt_path ? (await supabase.storage.from("receipts").createSignedUrl(e.receipt_path, 120)).data?.signedUrl : undefined;
  const { data: prop } = await supabase.from("proposals").select("chain_ref, status, execute_signature, verified_at").eq("expense_id", eid).maybeSingle();
  const { data: people } = await supabase.from("members").select("display_name, wallet").eq("org_id", id);
  const reader = solanaReader();
  const treasury = treasuryOf(org);
  // The state shown here is read from the chain, not from our database.
  let chain: ProposalState | null = null;
  let chainMembers: string[] | null = null;
  try { chainMembers = (await reader.getTreasuryConfig(org.multisig_ref)).members; } catch { /* shown as unavailable */ }
  if (prop) { try { chain = await reader.getProposalState(treasury, { chainRef: prop.chain_ref }); } catch { /* shown as unavailable */ } }
  const names = Object.fromEntries((people ?? []).filter((m) => m.wallet).map((m) => [m.wallet as string, m.display_name]));
  const money = (u: string) => `${formatUnits(u, org.asset.decimals)} ${org.asset.code} (devnet)`;
  const r = (e.ai_extraction ?? {}) as { provider?: string; amountUnits?: string; currency?: string; date?: string; category?: string; amount_matches_request?: boolean };

  return (
    <div className="page">
      <Link href={`/orgs/${id}/expenses`} className="back-link">Back to requests</Link>
      <header className="card card-tint card-pad flex flex-col gap-3">
        <div className="label">Spending request</div>
        <h1 className="page-title">{e.concept}</h1>
        <div className="flex flex-wrap items-center gap-3">
          <StatusChip status={e.status as ExpenseStatus} />
          <span className="tabular text-2xl font-semibold tracking-tight">{money(e.amount_units)}</span>
        </div>
      </header>

      <section className="card card-pad flex flex-col gap-2 text-sm">
        <div>Fund: <b>{fund?.name}</b></div>
        <div className="break-all">Pay to: <span className="rounded-lg bg-off px-2 py-1 font-mono text-xs">{e.payout_address}</span></div>
      </section>

      <section className="card card-pad flex flex-col gap-2 text-sm">
        <div className="label">Receipt (typed by the requester)</div>
        {e.receipt_sha256 ? (
          <>
            <div>{r.provider} · {r.date} · {r.category}</div>
            <div>Amount on the receipt: <b className="tabular">{r.amountUnits ? money(r.amountUnits) : "n/a"}</b> {r.currency ? `(${r.currency})` : ""}</div>
            {r.amount_matches_request === false && <p className="notice notice-warn mt-1">The receipt amount differs from the requested amount.</p>}
            {signed && <a href={signed} target="_blank" rel="noreferrer" className="link w-fit">Open the receipt file</a>}
            <div className="break-all rounded-xl bg-off p-2 font-mono text-xs text-ink-500">SHA-256 {e.receipt_sha256}</div>
          </>
        ) : <p>No receipt attached yet.</p>}
      </section>

      <ExpenseActions
        orgId={id} expenseId={eid} status={e.status as ExpenseStatus} isAdmin={ctx.member.role === "admin"} hasReceipt={!!e.receipt_sha256}
        decimals={org.asset.decimals} assetCode={org.asset.code} treasury={treasury} chainRef={prop?.chain_ref ?? null}
        chain={chain ? { status: chain.status, approvals: chain.approvals, rejections: chain.rejections, threshold: chain.threshold } : null}
        chainMembers={chainMembers} names={names}
        paid={e.status === "pagado" && prop?.execute_signature && prop.verified_at ? { signature: prop.execute_signature, verifiedAt: prop.verified_at, url: reader.explorerUrl("tx", prop.execute_signature) } : null}
      />
    </div>
  );
}
