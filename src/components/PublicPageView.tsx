import Link from "next/link";
import { formatUnits } from "@/domain/money";
import { buildTimeline } from "@/domain/timeline";
import { translator, type Locale } from "@/i18n";
import type { PublicPageData } from "@/server/publicPage";
import { formatUtc } from "@/lib/format";
import EmptyState from "./EmptyState";
import OrgAvatar from "./OrgAvatar";
import RequestTimeline from "./RequestTimeline";

const short = (s: string) => `${s.slice(0, 6)}…${s.slice(-6)}`;

/** Presentational: renders only the allowlisted PublicPageData. */
export default function PublicPageView({ d, locale = "en" }: { d: PublicPageData; locale?: Locale }) {
  const t = translator(locale);
  const money = (u: string) => `${formatUnits(u, d.asset.decimals)} ${d.asset.code}`;
  const stat = (label: string, value: string, strong = false) => (
    <div className="stat-fit flex min-w-0 flex-col gap-1">
      <div className="label">{label}</div>
      <div className={`tabular ${strong ? "text-2xl font-semibold tracking-tight" : "text-lg font-medium"}`}>{money(value)}</div>
    </div>
  );
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-4 pb-16 pt-6 sm:px-6">
      <header className="flex items-center gap-4">
        <OrgAvatar name={d.orgName} src={d.logoUrl} size="lg" />
        <div className="min-w-0">
          <div className="label">{t("Public transparency page")}</div>
          <h1 className="break-words">{d.orgName}</h1>
        </div>
      </header>
      {d.description && <p className="whitespace-pre-line break-words text-lg">{d.description}</p>}

      <section aria-label={t("Totals")} className="card card-pad grid grid-cols-1 gap-5 sm:grid-cols-3">
        {stat(t("Received"), d.totals.receivedUnits)}
        {stat(t("Spent"), d.totals.paidUnits)}
        {stat(t("Available"), d.totals.availableUnits, true)}
      </section>

      <section className="flex flex-col gap-3">
        <h2>{t("Verified payments")} ({d.payments.length})</h2>
        {d.payments.length === 0 && <EmptyState title={t("No payments yet")}>{t("A request counts as paid only after the transaction is checked on the chain.")}</EmptyState>}
        {d.payments.map((p) => (
          <article key={p.signature} className="card flex flex-col gap-3 !rounded-2xl p-4 text-sm">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="font-medium">{p.category ? t(p.category) : t("Payment")}{p.provider ? ` · ${p.provider}` : ""}</span>
              <span className="tabular text-base font-semibold">{money(p.amountUnits)}</span>
            </div>
            <div className="hint">{formatUtc(p.verifiedAt, locale)}</div>
            <RequestTimeline compact t={t} locale={locale} steps={buildTimeline({ status: "pagado", createdAt: p.requestedAt, needed: p.needed, approvals: p.needed, verifiedAt: p.verifiedAt, summary: true })} />
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <a href={p.explorerUrl} target="_blank" rel="noreferrer" className="link inline-flex min-h-11 items-center">{t("View transaction")} <span className="tabular ml-1">{short(p.signature)}</span></a>
              {p.receiptSha256 && <span className="hint break-all">{t("Receipt hash")}: <span className="tabular">{short(p.receiptSha256)}</span></span>}
            </div>
          </article>
        ))}
      </section>
      <footer className="hint"><Link href="/" className="link">samehere</Link></footer>
    </div>
  );
}
