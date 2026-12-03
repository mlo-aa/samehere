import Link from "next/link";
import EmptyState from "@/components/EmptyState";
import OrgAvatar from "@/components/OrgAvatar";
import { StatusChip } from "@/components/BrandShapes";
import PageHeader from "@/components/ui/PageHeader";
import { formatUnits } from "@/domain/money";
import type { MonthFlow } from "@/domain/opsDashboard";
import type { T } from "@/i18n";
import type { DashboardData } from "@/server/opsData";

interface Props { exportError?: string | null; locale: "en" | "es"; orgId: string; org: { name: string; chain: "solana" | "stellar"; code: string; decimals: number; logoUrl?: string | null; description?: string | null }; data: DashboardData; now: Date; t: T }

const MONTH_NAMES = (locale: string, month: string) => new Intl.DateTimeFormat(locale, { month: "short", timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`));

/** At most `n` decimals, truncated (an average of integer units has long tails that mean nothing). */
export function trimDecimals(v: string, n: number): string {
  const [i, f = ""] = v.split(".");
  const cut = f.slice(0, n).replace(/0+$/, "");
  return cut ? `${i}.${cut}` : i;
}

/** Runway in months with one decimal; very long runways read as "99+". */
export function runwayText(tenths: bigint | null, t: T): string {
  if (tenths === null) return t("No payments yet");
  if (tenths > 990n) return t("99+ months");
  return t("{n} months", { n: `${tenths / 10n}.${tenths % 10n}` });
}

/** Bars (deposits and payments) and a line (balance at the end of each month). Server-rendered SVG; the table below is the accessible version. */
function MonthlyChart({ flows, money, locale, t }: { flows: MonthFlow[]; money: (u: bigint) => string; locale: string; t: T }) {
  const W = 640, H = 220, padL = 8, padB = 24, padT = 12;
  const max = flows.reduce((m, f) => (f.inflow > m ? f.inflow : f.outflow > m ? f.outflow : f.endBalance > m ? f.endBalance : m), 1n);
  const top = max <= 0n ? 1n : max;
  const y = (v: bigint) => H - padB - Number((v < 0n ? 0n : v) * 1000n / top) / 1000 * (H - padB - padT);
  const slot = (W - padL * 2) / flows.length;
  const bw = Math.min(22, slot / 3);
  const line = flows.map((f, i) => `${padL + slot * i + slot / 2},${y(f.endBalance).toFixed(1)}`).join(" ");
  return (
    <figure className="flex flex-col gap-3">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t("Deposits, payments and balance by month, last 6 months")} className="h-auto w-full">
        <line x1={padL} x2={W - padL} y1={H - padB} y2={H - padB} stroke="var(--color-stone)" />
        {flows.map((f, i) => {
          const cx = padL + slot * i + slot / 2;
          return (
            <g key={f.month}>
              <rect x={cx - bw - 1} width={bw} y={y(f.inflow)} height={Math.max(0, H - padB - y(f.inflow))} rx="4" fill="var(--color-sky)" />
              <rect x={cx + 1} width={bw} y={y(f.outflow)} height={Math.max(0, H - padB - y(f.outflow))} rx="4" fill="var(--color-ocean)" />
              <text x={cx} y={H - 5} textAnchor="middle" fontSize="16" fill="var(--color-ink-500)">{MONTH_NAMES(locale, f.month)}</text>
            </g>
          );
        })}
        <polyline points={line} fill="none" stroke="var(--color-ink)" strokeWidth="2" strokeLinejoin="round" />
        {flows.map((f, i) => <circle key={f.month} cx={padL + slot * i + slot / 2} cy={y(f.endBalance)} r="3" fill="var(--color-ink)" />)}
      </svg>
      <figcaption className="flex flex-wrap gap-4 text-xs text-ink-500">
        <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="h-2.5 w-2.5 rounded-sm bg-sky" />{t("Deposits")}</span>
        <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="h-2.5 w-2.5 rounded-sm bg-ocean" />{t("Payments (Paid)")}</span>
        <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="h-0.5 w-4 bg-ink" />{t("Balance at month end")}</span>
      </figcaption>
      <div className="sr-only"><table>
        <caption>{t("Monthly figures")}</caption>
        <thead><tr><th>{t("Month")}</th><th>{t("Deposits")}</th><th>{t("Payments (Paid)")}</th><th>{t("Balance at month end")}</th></tr></thead>
        <tbody>{flows.map((f) => <tr key={f.month}><td>{f.month}</td><td>{money(f.inflow)}</td><td>{money(f.outflow)}</td><td>{money(f.endBalance)}</td></tr>)}</tbody>
      </table></div>
    </figure>
  );
}

export default function DashboardView({ exportError, locale, orgId, org, data, now, t }: Props) {
  const net = org.chain === "stellar" ? "testnet" : "devnet";
  const money = (u: bigint | string) => `${trimDecimals(formatUnits(u, org.decimals), 2)} ${org.code} (${net})`;
  const s = data.summary;
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const defaultFrom = iso(new Date(now.getTime() - 29 * 86_400_000));
  const kpi = (label: string, value: string, hint?: string) => (
    <div className="card card-pad flex flex-col gap-1"><div className="label">{label}</div><div className="tabular text-2xl font-semibold tracking-tight">{value}</div>{hint && <div className="hint">{hint}</div>}</div>
  );
  return (
    <div className="page page-fill stagger">
      <div className="flex items-center gap-3" data-testid="org-identity">
        <OrgAvatar name={org.name} src={org.logoUrl} />
        <div className="min-w-0"><div className="truncate font-semibold tracking-tight">{org.name}</div>{org.description && <p className="hint line-clamp-2">{org.description}</p>}</div>
      </div>
      <PageHeader title={t("Treasury dashboard")} help={t("Where the money is, where it goes, what waits for a signature, and reports you can download.")} />

      {data.balanceUnits === null || !s || !data.flows ? (
        <p role="status" className="notice notice-warn">{t("We could not read the shared account right now, so the figures are paused. Try again in a moment.")}</p>
      ) : (
        <>
          <section aria-label={t("Treasury overview")} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {kpi(t("Balance"), money(data.balanceUnits), t("Read from the chain."))}
            {kpi(t("This month"), `+${money(s.thisMonth.inflow)}`, t("Paid out: {amount}", { amount: money(s.thisMonth.outflow) }))}
            {kpi(t("Last month"), s.previousMonth ? `+${money(s.previousMonth.inflow)}` : "—", s.previousMonth ? t("Paid out: {amount}", { amount: money(s.previousMonth.outflow) }) : undefined)}
            {kpi(t("Runway"), runwayText(s.runwayTenths, t), t("Average monthly spend: {amount}", { amount: money(s.avgMonthlySpend) }))}
          </section>
          <section className="card card-pad flex flex-col gap-3" aria-labelledby="chart-title">
            <h2 id="chart-title" className="text-xl font-semibold tracking-tight">{t("Balance and spending by month")}</h2>
            <MonthlyChart flows={data.flows} money={(u) => money(u)} locale={locale} t={t} />
          </section>
        </>
      )}

      <section className="card card-pad flex flex-col gap-3" aria-labelledby="queue-title">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="queue-title" className="text-xl font-semibold tracking-tight">{t("Approval queue")}</h2>
          <span className="chip tabular">{t("{n} waiting", { n: data.queue.length })}{data.queueTruncated ? "+" : ""}</span>
        </div>
        {data.queue.length === 0 ? (
          <EmptyState title={t("Nothing is waiting")}>{t("Requests that need a review, a signature or an execution show up here, oldest first.")}</EmptyState>
        ) : (
          <ul className="flex flex-col gap-2">
            {data.queue.map((q) => (
              <li key={q.id} className="flex flex-col gap-3 rounded-2xl border border-stone bg-white p-3 sm:flex-row sm:items-center sm:justify-between">
                <span className="min-w-0 sm:flex-1">
                  <span className="block break-words font-medium sm:truncate">{q.concept}</span>
                  <span className="hint tabular">{money(q.amountUnits)} · {q.requester}</span>
                  <span className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                    <span className={`chip tabular ${q.stale ? "chip-warn" : ""}`}>{q.daysWaiting === 0 ? t("Today") : t("{n} days waiting", { n: q.daysWaiting })}</span>
                    {q.stale && <span className="chip chip-warn">{t("Slow: more than 3 days")}</span>}
                    {q.status === "solicitado" && <span className="text-ink-500">{t("Needs a review and a proposal")}</span>}
                    {q.missing && q.missing.length > 0 && <span className="text-ink-500">{t("Still to sign: {names}", { names: q.missing.join(", ") })}</span>}
                    {q.missing === null && <span className="text-ink-500">{t("Signatures could not be read right now")}</span>}
                    {q.missing && q.missing.length === 0 && q.status === "aprobado" && <span className="text-ink-500">{t("Approved: ready to execute")}</span>}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-3">
                  <StatusChip status={q.status} label={{ solicitado: t("Requested"), propuesto: t("Awaiting approvals"), aprobado: t("Approved · ready to pay"), pagado: t("Paid · verified on-chain"), rechazado: t("Rejected") }[q.status]} />
                  <Link href={`/orgs/${orgId}/expenses/${q.id}`} className="btn btn-outline btn-sm">{q.status === "aprobado" ? t("Execute") : q.status === "propuesto" ? t("Approve") : t("Review")}</Link>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card card-pad flex flex-col gap-4" aria-labelledby="export-title">
        <div>
          <h2 id="export-title" className="text-xl font-semibold tracking-tight">{t("Download a report")}</h2>
          <p className="page-help">{t("Pick a date range and download every request in it as a CSV or a PDF. Receipt links open the request page, which only shows the file to people who may see it.")}</p>
        </div>
        {exportError && <p role="alert" className="notice notice-danger">{exportError}</p>}
        <form method="get" action={`/api/orgs/${orgId}/report/export`} className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1"><span className="label">{t("From")}</span><input className="input" type="date" name="from" required defaultValue={defaultFrom} max={iso(now)} /></label>
          <label className="flex flex-col gap-1"><span className="label">{t("To")}</span><input className="input" type="date" name="to" required defaultValue={iso(now)} /></label>
          <button className="btn btn-outline" name="format" value="csv">{t("Download CSV")}</button>
          <button className="btn btn-outline" name="format" value="pdf">{t("Download PDF")}</button>
        </form>
      </section>
    </div>
  );
}
