import Link from "next/link";
import PageHeader from "@/components/ui/PageHeader";
import { RANGES, type MetricsRange, type WeekPoint } from "@/domain/metrics";
import { formatUnits } from "@/domain/money";
import { trimDecimals } from "@/app/orgs/[id]/dashboard/DashboardView";
import type { Metrics, TxItem } from "@/server/metricsData";

const RANGE_LABEL: Record<MetricsRange, string> = { "7d": "7 days", "30d": "30 days", all: "All time" };
const href = (range: MetricsRange, tests: boolean, base = "/admin/metrics") => `${base}?range=${range}${tests ? "&tests=1" : ""}`;
const short = (h: string) => `${h.slice(0, 8)}…${h.slice(-6)}`;
const day = (iso: string) => iso.slice(0, 10);
const KIND: Record<TxItem["kind"], string> = { payment: "Payment executed", deposit: "Deposit", rotation: "Admin rotation" };

/** Bars of what was added each week, with the running total as a line. Server-rendered SVG; the table is the accessible version. */
function GrowthChart({ title, points, color }: { title: string; points: WeekPoint[]; color: string }) {
  const W = 640, H = 190, padB = 24, padT = 14;
  const maxTotal = Math.max(1, ...points.map((p) => p.total));
  const maxAdded = Math.max(1, ...points.map((p) => p.added));
  const slot = W / points.length, bw = Math.min(26, slot * 0.55);
  const yBar = (v: number) => H - padB - (v / maxAdded) * (H - padB - padT) * 0.6;
  const yLine = (v: number) => H - padB - (v / maxTotal) * (H - padB - padT);
  const line = points.map((p, i) => `${(slot * i + slot / 2).toFixed(1)},${yLine(p.total).toFixed(1)}`).join(" ");
  return (
    <figure className="flex flex-col gap-2">
      <figcaption className="label">{title}</figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${title}: ${points.map((p) => `${p.week} ${p.total}`).join(", ")}`} className="h-auto w-full">
        <line x1="0" x2={W} y1={H - padB} y2={H - padB} stroke="var(--color-stone)" />
        {points.map((p, i) => {
          const cx = slot * i + slot / 2;
          return (
            <g key={p.week}>
              <rect x={cx - bw / 2} width={bw} y={yBar(p.added)} height={Math.max(0, H - padB - yBar(p.added))} rx="4" fill={color} opacity="0.55" />
              <text x={cx} y={H - 6} textAnchor="middle" fontSize="14" fill="var(--color-ink-500)">{p.week.slice(5)}</text>
              {p.added > 0 && <text x={cx} y={yBar(p.added) - 4} textAnchor="middle" fontSize="13" fill="var(--color-ink)">+{p.added}</text>}
            </g>
          );
        })}
        <polyline points={line} fill="none" stroke="var(--color-ink)" strokeWidth="2" strokeLinejoin="round" />
        {points.map((p, i) => <circle key={p.week} cx={slot * i + slot / 2} cy={yLine(p.total)} r="3" fill="var(--color-ink)" />)}
      </svg>
      <div className="flex flex-wrap gap-4 text-xs text-ink-500">
        <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="h-2.5 w-2.5 rounded-sm" style={{ background: color, opacity: 0.55 }} />Added that week</span>
        <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="h-0.5 w-4 bg-ink" />Running total (ends at {points[points.length - 1]?.total ?? 0})</span>
      </div>
      <div className="sr-only"><table><caption>{title}</caption><thead><tr><th>Week of</th><th>Added</th><th>Total</th></tr></thead>
        <tbody>{points.map((p) => <tr key={p.week}><td>{p.week}</td><td>{p.added}</td><td>{p.total}</td></tr>)}</tbody></table></div>
    </figure>
  );
}

const Kpi = ({ label, value, hint }: { label: string; value: string | number; hint?: string }) => (
  <div className="card card-pad flex flex-col gap-1"><div className="label">{label}</div><div className="tabular text-2xl font-semibold tracking-tight">{value}</div>{hint && <div className="hint">{hint}</div>}</div>
);

export default function MetricsView({ m }: { m: Metrics }) {
  const money = (u: string) => `${trimDecimals(formatUnits(u, m.asset.decimals), 2)} ${m.asset.code}`;
  const inR = m.range === "all" ? "" : ` in the last ${RANGE_LABEL[m.range]}`;
  const txs = m.tx.items.slice(0, 60);
  return (
    <div className="page page-fill stagger">
      <PageHeader
        eyebrow="Private"
        title="Metrics"
        help={`What samehere has done on the Stellar test network, read from the database and the chain. Updated ${m.generatedAt.slice(0, 16).replace("T", " ")} UTC.`}
        actions={<a className="btn btn-primary" href={href(m.range, m.includeTests, "/admin/metrics/export")} download>Export CSV</a>}
      />

      <nav aria-label="Filters" className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label="Range" className="inline-flex gap-1 rounded-full border border-stone bg-white p-1">
          {RANGES.map((r) => (
            <Link key={r} href={href(r, m.includeTests)} aria-current={r === m.range ? "true" : undefined} className={`rounded-full px-4 py-1.5 text-sm ${r === m.range ? "bg-ink text-white" : "text-ink-500 hover:text-ink"}`}>{RANGE_LABEL[r]}</Link>
          ))}
        </div>
        <Link href={href(m.range, !m.includeTests)} role="switch" aria-checked={m.includeTests} className="chip">
          <span aria-hidden="true" className={`inline-block h-3 w-3 rounded-full border border-ink ${m.includeTests ? "bg-ink" : ""}`} />Include test organizations
        </Link>
        {!m.testFlagAvailable && <span className="chip chip-warn">Run migration 0016 to be able to mark test organizations</span>}
      </nav>

      <section aria-label="Headline numbers" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label="Treasury contracts" value={m.contracts.total} hint={`${m.contracts.v2} on v2 · ${m.contracts.v1} on v1${m.contracts.inRange !== m.contracts.total ? ` · ${m.contracts.inRange} new${inR}` : ""}`} />
        <Kpi label="USDC moved" value={money(m.volume.totalUnits)} hint={`Paid out ${money(m.volume.paidUnits)} · deposited ${money(m.volume.depositedUnits)}${inR}`} />
        <Kpi label="Payments executed" value={m.tx.payments} hint={`At least ${m.tx.approvalsMin} approvals on the chain${inR}`} />
        <Kpi label="Admin rotations" value={m.tx.rotations} hint={`Deposits: ${m.tx.deposits}${inR}`} />
        <Kpi label="Users" value={m.people.users} hint={m.range === "all" ? undefined : `${m.people.usersInRange} new${inR}`} />
        <Kpi label="Wallets linked" value={m.people.wallets} hint={m.range === "all" ? undefined : `${m.people.walletsInRange} new${inR}`} />
        <Kpi label="Active admins" value={m.people.admins} hint="Admins whose wallet is verified" />
        <Kpi label="Organizations" value={m.people.orgs} hint={m.range === "all" ? `${m.activity.activeOrgs} with activity in 30 days` : `${m.people.orgsInRange} new${inR} · ${m.activity.activeOrgs} active in 30 days`} />
      </section>

      <section className="grid gap-3 sm:grid-cols-2" aria-label="Active people">
        <Kpi label="Signed in, last 7 days" value={m.activity.active7} hint="Users whose last sign-in was in the window" />
        <Kpi label="Signed in, last 30 days" value={m.activity.active30} />
      </section>

      <section className="card card-pad grid gap-6 lg:grid-cols-2" aria-labelledby="growth-title">
        <h2 id="growth-title" className="text-xl font-semibold tracking-tight lg:col-span-2">Growth by week</h2>
        <GrowthChart title="Users" points={m.growth.users} color="var(--color-sky)" />
        <GrowthChart title="Organizations" points={m.growth.orgs} color="var(--color-ocean)" />
      </section>

      <section className="card card-pad flex flex-col gap-3" aria-labelledby="tx-title">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="tx-title" className="text-xl font-semibold tracking-tight">Transactions on the chain</h2>
          <span className="chip tabular">{m.tx.items.length} in view{m.tx.items.length > txs.length ? ` · latest ${txs.length} shown, all in the CSV` : ""}</span>
        </div>
        {txs.length === 0 ? <p className="hint">Nothing in this range.</p> : (
          <ul className="flex flex-col gap-2">
            {txs.map((t, i) => (
              <li key={`${t.hash ?? t.url}-${i}`} className="flex flex-col gap-1 rounded-2xl border border-stone bg-white p-3 sm:flex-row sm:items-center sm:justify-between">
                <span className="min-w-0"><span className="font-medium">{KIND[t.kind]}</span> <span className="hint">· {t.org} · {day(t.at)}</span></span>
                <span className="flex items-center gap-3 text-sm">
                  {t.amountUnits !== null && <span className="tabular">{money(t.amountUnits)}</span>}
                  <a className="underline underline-offset-4" href={t.url} target="_blank" rel="noreferrer noopener">{t.hash ? short(t.hash) : "Contract"} ↗</a>
                </span>
              </li>
            ))}
          </ul>
        )}
        <p className="hint">Approvals and rotations are not stored with their own transaction hash: approvals are counted as the minimum the chain required for each executed payment, and a rotation links to the treasury contract.</p>
      </section>

      <section className="card card-pad flex flex-col gap-3" aria-labelledby="contracts-title">
        <h2 id="contracts-title" className="text-xl font-semibold tracking-tight">Treasury contracts</h2>
        {m.contracts.estimated > 0 && <p role="status" className="notice notice-warn">{m.contracts.estimated} could not be read from the chain right now: their version is estimated by creation date.</p>}
        {m.contracts.items.length === 0 ? <p className="hint">No treasury contracts yet.</p> : (
          <ul className="flex flex-col gap-2">
            {m.contracts.items.map((c) => (
              <li key={c.orgId} className="flex flex-col gap-1 rounded-2xl border border-stone bg-white p-3 sm:flex-row sm:items-center sm:justify-between">
                <span className="min-w-0"><span className="font-medium">{c.name}</span> <span className="hint">· {day(c.createdAt)}{c.isTest ? " · test" : ""}</span></span>
                <span className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="chip">{c.version} · {c.method}</span>
                  {c.wasmHash && <span className="hint tabular" title={c.wasmHash}>wasm {c.wasmHash.slice(0, 8)}…</span>}
                  <a className="underline underline-offset-4" href={c.url} target="_blank" rel="noreferrer noopener">{c.address.slice(0, 6)}…{c.address.slice(-4)} ↗</a>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card card-pad flex flex-col gap-3" aria-labelledby="members-title">
        <h2 id="members-title" className="text-xl font-semibold tracking-tight">Members per organization</h2>
        {m.people.perOrg.length === 0 ? <p className="hint">No organizations yet.</p> : (
          <div className="overflow-x-auto"><table className="w-full text-left text-sm">
            <thead><tr className="label"><th className="py-2 pr-4">Organization</th><th className="pr-4">Total</th><th className="pr-4">Admins</th><th className="pr-4">Requesters</th><th>Readers</th></tr></thead>
            <tbody>{m.people.perOrg.map((o) => (
              <tr key={o.org} className="border-t border-stone"><td className="py-2 pr-4">{o.org}{o.isTest ? <span className="hint"> · test</span> : null}</td><td className="tabular pr-4">{o.total}</td><td className="tabular pr-4">{o.admins}</td><td className="tabular pr-4">{o.requesters}</td><td className="tabular">{o.readers}</td></tr>
            ))}</tbody>
          </table></div>
        )}
      </section>
    </div>
  );
}
