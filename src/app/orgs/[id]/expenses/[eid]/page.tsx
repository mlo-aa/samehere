import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ExpenseStatus } from "@/domain/expense";
import { formatUnits } from "@/domain/money";
import { STATUS_LABEL, STATUS_STYLE } from "@/lib/expenseUi";
import type { ProposalState } from "@/chain/port";
import { getOrgContext, treasuryOf } from "@/server/context";
import { HttpError, solanaReader } from "@/server/http";
import ExpenseActions from "./ExpenseActions";

export default function ExpensePage(props: PageProps<"/orgs/[id]/expenses/[eid]">) {
  return (
    <Suspense fallback={<p className="p-6 text-sm text-ink-500">Loading...</p>}>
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
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-5 p-6">
      <Link href={`/orgs/${id}/expenses`} className="font-mono text-xs uppercase tracking-widest text-ink-500">Back to requests</Link>
      <h1 className="text-4xl font-semibold tracking-tighter">{e.concept}</h1>
      <div className="flex flex-wrap items-center gap-3">
        <span className={`rounded-full px-3 py-1 text-sm font-medium ${STATUS_STYLE[e.status as ExpenseStatus]}`}>{STATUS_LABEL[e.status as ExpenseStatus]}</span>
        <span className="text-2xl font-semibold tracking-tight">{money(e.amount_units)}</span>
      </div>

      <section className="flex flex-col gap-1 rounded-3xl border border-stone bg-off p-4 text-sm">
        <div>Fund: <b>{fund?.name}</b></div>
        <div className="break-all">Pay to: <span className="font-mono text-xs">{e.payout_address}</span></div>
      </section>

      <section className="flex flex-col gap-1 rounded-3xl border border-stone bg-off p-4 text-sm">
        <div className="font-mono text-xs uppercase tracking-widest text-ink-500">Receipt (typed by the requester)</div>
        {e.receipt_sha256 ? (
          <>
            <div>{r.provider} · {r.date} · {r.category}</div>
            <div>Amount on the receipt: <b>{r.amountUnits ? money(r.amountUnits) : "n/a"}</b> {r.currency ? `(${r.currency})` : ""}</div>
            {r.amount_matches_request === false && <p className="mt-1 rounded-2xl bg-lime-200 p-2">The receipt amount differs from the requested amount.</p>}
            {signed && <a href={signed} target="_blank" rel="noreferrer" className="text-ocean underline">Open the receipt file</a>}
            <div className="break-all font-mono text-xs text-ink-500">SHA-256 {e.receipt_sha256}</div>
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
    </main>
  );
}
