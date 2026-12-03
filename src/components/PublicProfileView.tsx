import Link from "next/link";
import { formatUnits } from "@/domain/money";
import { buildTimeline } from "@/domain/timeline";
import { translator, type Locale } from "@/i18n";
import { formatUtc } from "@/lib/format";
import type { PublicFund, PublicFundSummary, PublicOrgHeader, PublicProfile } from "@/server/publicPage";
import EmptyState from "./EmptyState";
import OrgAvatar from "./OrgAvatar";
import RequestTimeline from "./RequestTimeline";

const short = (s: string) => `${s.slice(0, 6)}…${s.slice(-6)}`;

function Header({ d, locale, label }: { d: PublicOrgHeader; locale: Locale; label: string }) {
  const t = translator(locale);
  return (
    <>
      <header className="flex items-center gap-4">
        <OrgAvatar name={d.orgName} src={d.logoUrl} size="lg" />
        <div className="min-w-0">
          <div className="label">{label}</div>
          <h1 className="break-words">{d.orgName}</h1>
        </div>
      </header>
      {d.description && <p className="whitespace-pre-line break-words text-lg">{d.description}</p>}
      {d.links.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label={t("Links")}>
          {d.links.map((l) => <li key={l.url}><a href={l.url} target="_blank" rel="noopener noreferrer nofollow" className="btn btn-outline btn-sm">{l.label}</a></li>)}
        </ul>
      )}
    </>
  );
}

function Stat({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="stat-fit flex min-w-0 flex-col gap-1">
      <div className="label">{label}</div>
      <div className={`tabular ${strong ? "text-2xl font-semibold tracking-tight" : "text-lg font-medium"}`}>{value}</div>
    </div>
  );
}

const frame = "mx-auto flex w-full max-w-3xl flex-col gap-8 px-4 pb-16 pt-6 sm:px-6";

/** The profile: who the community is and ONLY the funds its admins marked public. No total balance, no figures of other funds. Presentational. */
export function PublicProfileView({ d, locale = "en" }: { d: PublicProfile; locale?: Locale }) {
  const t = translator(locale);
  const money = (u: string) => `${formatUnits(u, d.asset.decimals)} ${d.asset.code}`;
  return (
    <div className={frame}>
      <Header d={d} locale={locale} label={t("Public profile")} />
      <section className="flex flex-col gap-3" aria-labelledby="funds-title">
        <h2 id="funds-title">{t("Funds")}</h2>
        {d.funds.length === 0 && <EmptyState title={t("No public funds yet")}>{t("This community has not shared any fund yet.")}</EmptyState>}
        {d.funds.map((f: PublicFundSummary) => (
          <Link key={f.id} href={`/c/${d.slug}/f/${f.id}`} className="card card-link flex flex-col gap-3 p-4">
            <div className="min-w-0">
              <div className="break-words text-lg font-semibold tracking-tight">{f.name}</div>
              {f.description && <p className="hint line-clamp-2">{f.description}</p>}
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {f.budgetUnits && <Stat label={t("Assigned")} value={money(f.budgetUnits)} />}
              <Stat label={t("Received")} value={money(f.receivedUnits)} />
              <Stat label={t("Spent")} value={money(f.spentUnits)} />
            </div>
          </Link>
        ))}
      </section>
    </div>
  );
}

/** One public fund: figures, verified payments (with the summary timeline), photos and metrics reported by the community. Presentational. */
export function PublicFundView({ d, locale = "en" }: { d: PublicFund; locale?: Locale }) {
  const t = translator(locale);
  const money = (u: string) => `${formatUnits(u, d.asset.decimals)} ${d.asset.code}`;
  const f = d.fund;
  return (
    <div className={frame}>
      <Link href={`/c/${d.slug}`} className="back-link">{d.orgName}</Link>
      <header className="flex flex-col gap-2">
        <div className="label">{t("Public fund")}</div>
        <h1 className="break-words">{f.name}</h1>
        {f.description && <p className="whitespace-pre-line break-words text-lg">{f.description}</p>}
      </header>

      <section aria-label={t("Totals")} className="card card-pad grid grid-cols-1 gap-5 sm:grid-cols-3">
        {f.budgetUnits ? <Stat label={t("Assigned")} value={money(f.budgetUnits)} /> : <Stat label={t("Received")} value={money(f.receivedUnits)} />}
        {f.budgetUnits && <Stat label={t("Received")} value={money(f.receivedUnits)} />}
        <Stat label={t("Spent")} value={money(f.spentUnits)} strong />
      </section>

      {d.metrics.length > 0 && (
        <section className="flex flex-col gap-3" aria-labelledby="impact-title">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="impact-title">{t("Impact")}</h2>
            <span className="chip">{t("Reported by the community")}</span>
          </div>
          <ul className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 sm:grid-cols-3">
            {d.metrics.map((m, i) => (
              <li key={i} className="card flex min-w-0 flex-col gap-1 !rounded-2xl p-4">
                <span className="tabular break-words text-2xl font-semibold tracking-tight">{m.value}</span>
                <span className="hint break-words">{m.label}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {d.photos.length > 0 && (
        <section className="flex flex-col gap-3" aria-labelledby="photos-title">
          <h2 id="photos-title">{t("Photos")}</h2>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {d.photos.map((p) => (
              <li key={p.url}>
                <figure className="flex flex-col gap-1">
                  {/* eslint-disable-next-line @next/next/no-img-element -- a public file already resized to at most 1600 px by the server */}
                  <img src={p.url} alt={p.caption ?? t("Photo of the fund")} loading="lazy" decoding="async" className="aspect-square w-full rounded-2xl bg-white object-cover" />
                  {p.caption && <figcaption className="hint break-words !text-sm">{p.caption}</figcaption>}
                </figure>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="flex flex-col gap-3">
        <h2>{t("Verified payments")} ({d.payments.length})</h2>
        {d.payments.length === 0 && <EmptyState title={t("No payments yet")}>{t("A request counts as paid only after the transaction is checked on the chain.")}</EmptyState>}
        {d.payments.map((p) => (
          <article key={p.signature} className="card flex flex-col gap-3 !rounded-2xl p-4 text-sm">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="min-w-0 break-words font-medium">{p.category ? t(p.category) : t("Payment")}{p.provider ? ` · ${p.provider}` : ""}</span>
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
    </div>
  );
}
