import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ExpenseStatus } from "@/domain/expense";
import { formatUnits } from "@/domain/money";
import { StatusChip } from "@/components/BrandShapes";
import { PageSkeleton } from "@/components/ui/Skeleton";
import type { ProposalState } from "@/chain/port";
import { getOrgContext, treasuryOf } from "@/server/context";
import { HttpError, readerFor } from "@/server/http";
import ExpenseActions from "./ExpenseActions";
import { getLocale, getT } from "@/i18n/server";
import RequestTimeline from "@/components/RequestTimeline";
import { buildTimeline } from "@/domain/timeline";
import { paymentReadiness } from "@/domain/readiness";
import { readinessText } from "@/lib/readinessText";
import { declaredTeamOf } from "@/server/context";

export default function ExpensePage(props: PageProps<"/orgs/[id]/expenses/[eid]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={props.params} />
    </Suspense>
  );
}

async function Content({ params }: { params: PageProps<"/orgs/[id]/expenses/[eid]">["params"] }) {
  const { id, eid } = await params;
  const t = await getT();
  const locale = await getLocale();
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
  const { data: people } = await supabase.from("members").select("id, display_name, wallet").eq("org_id", id);
  const reader = readerFor(org.chain);
  const treasury = treasuryOf(org);
  // The state shown here is read from the chain, not from our database.
  let chain: ProposalState | null = null;
  let chainMembers: string[] | null = null;
  // Payments are on only when the chain has the team the organization declares (migration 0005). Unreadable chain: off.
  let paymentsOff: string | null = t("We could not read the shared account right now, so payments are paused until we can.");
  try {
    const cfg = await reader.getTreasuryConfig(org.multisig_ref);
    chainMembers = cfg.members;
    const r = paymentReadiness(declaredTeamOf(org), { threshold: cfg.threshold, members: cfg.members.length });
    paymentsOff = r.ready ? null : readinessText(r, { members: cfg.members.length, threshold: cfg.threshold }, declaredTeamOf(org), t);
  } catch { /* shown as unavailable */ }
  if (prop) { try { chain = await reader.getProposalState(treasury, { chainRef: prop.chain_ref }); } catch { /* shown as unavailable */ } }
  const names = Object.fromEntries((people ?? []).filter((m) => m.wallet).map((m) => [m.wallet as string, m.display_name]));
  const statusLabel: Record<ExpenseStatus, string> = { solicitado: t("Requested"), propuesto: t("Awaiting approvals"), aprobado: t("Approved · ready to pay"), pagado: t("Paid · verified on-chain"), rechazado: t("Rejected") };
  const money = (u: string) => `${formatUnits(u, org.asset.decimals)} ${org.asset.code}`;
  const { data: evs } = await supabase.from("events").select("type, created_at").eq("org_id", id).contains("payload", { expense_id: eid }).in("type", ["expense.approved", "expense.rejected"]);
  const when = (type: string) => evs?.find((x) => x.type === type)?.created_at ?? null;
  const requester = (people ?? []).find((m) => m.display_name && e.requester_id === m.id);
  const steps = buildTimeline({
    status: e.status as ExpenseStatus, createdAt: e.created_at, needed: declaredTeamOf(org).threshold, approvals: chain?.approvals.length ?? 0,
    approverNames: (chain?.approvals ?? []).map((w) => names[w] ?? ""), ...(requester ? { requesterName: requester.display_name as string } : {}),
    approvedAt: when("expense.approved"), rejectedAt: when("expense.rejected"), verifiedAt: prop?.verified_at ?? null,
    txUrl: prop?.execute_signature ? reader.explorerUrl("tx", prop.execute_signature) : null,
  });
  const r = (e.ai_extraction ?? {}) as { provider?: string; amountUnits?: string; currency?: string; date?: string; category?: string; amount_matches_request?: boolean };

  return (
    <div className="page">
      <Link href={`/orgs/${id}/expenses`} className="back-link">{t("Back to requests")}</Link>
      <header className="card card-tint card-pad flex flex-col gap-3">
        <div className="label">{t("Spending request")}</div>
        <h1 className="page-title">{e.concept}</h1>
        <p className="page-help">{e.status === "pagado" ? t("Paid: the server verified this payment on-chain.") : e.status === "rechazado" ? t("This request was declined. No payment will be made.") : t("Review the receipt below, then approve with a wallet. It is paid only after the server verifies it on-chain.")}</p>
        <div className="flex flex-wrap items-center gap-3">
          <StatusChip status={e.status as ExpenseStatus} label={statusLabel[e.status as ExpenseStatus]} />
          <span className="tabular text-2xl font-semibold tracking-tight">{money(e.amount_units)}</span>
        </div>
      </header>

      <section className="card card-pad flex flex-col gap-3" aria-labelledby="progress-title">
        <h2 id="progress-title" className="label">{t("Request progress")}</h2>
        <RequestTimeline steps={steps} t={t} locale={locale} />
      </section>

      <section className="card card-pad flex flex-col gap-2 text-sm">
        <div>{t("Fund")}: <b>{fund?.name}</b></div>
        <div className="break-all">{t("Pay to")}: <span className="rounded-lg bg-off px-2 py-1 font-mono text-xs">{e.payout_address}</span></div>
      </section>

      <section className="card card-pad flex flex-col gap-2 text-sm">
        <div className="label">{t("Receipt (typed by the requester)")}</div>
        {e.receipt_sha256 ? (
          <>
            <div>{r.provider} · {r.date} · {r.category ? t(r.category) : ""}</div>
            <div>{t("Amount on the receipt")}: <b className="tabular">{r.amountUnits ? money(r.amountUnits) : t("n/a")}</b> {r.currency ? `(${r.currency})` : ""}</div>
            {r.amount_matches_request === false && <p className="notice notice-warn mt-1">{t("The receipt amount differs from the requested amount.")}</p>}
            {signed && <a href={signed} target="_blank" rel="noreferrer" className="link w-fit">{t("Open the receipt file")}</a>}
            <div className="break-all rounded-xl bg-off p-2 font-mono text-xs text-ink-500">SHA-256 {e.receipt_sha256}</div>
          </>
        ) : <p>{t("No receipt attached yet.")}</p>}
      </section>

      <ExpenseActions
        orgId={id} expenseId={eid} status={e.status as ExpenseStatus} isAdmin={ctx.member.role === "admin"} hasReceipt={!!e.receipt_sha256}
        decimals={org.asset.decimals} assetCode={org.asset.code} treasury={treasury} chainRef={prop?.chain_ref ?? null}
        chain={chain ? { status: chain.status, approvals: chain.approvals, rejections: chain.rejections, threshold: chain.threshold } : null}
        chainMembers={chainMembers} names={names} paymentsOff={paymentsOff}
        paid={e.status === "pagado" && prop?.execute_signature && prop.verified_at ? { signature: prop.execute_signature, verifiedAt: prop.verified_at, url: reader.explorerUrl("tx", prop.execute_signature) } : null}
      />
    </div>
  );
}
