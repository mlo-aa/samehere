import { formatUnits } from "@/domain/money";
import type { PublicReport } from "@/server/publicReport";
import { FaintShape, Shape } from "./BrandShapes";
import EmptyState from "./EmptyState";
import Logo from "./Logo";

const short = (s: string) => `${s.slice(0, 6)}…${s.slice(-6)}`;

/** Presentational only: it renders what it is given. The public page gives it the allowlisted PublicReport and nothing else. */
export default function ReportView({ report, summary }: { report: PublicReport; summary: { text: string; ai: boolean } }) {
  const money = (u: string) => `${formatUnits(u, report.asset.decimals)} ${report.asset.code} (${report.network})`;
  const stat = (label: string, value: string, strong = false) => (
    <div className="flex flex-col gap-1">
      <div className="label">{label}</div>
      <div className={`tabular ${strong ? "text-2xl font-semibold tracking-tight" : "text-lg font-medium"}`}>{money(value)}</div>
    </div>
  );
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-6 pb-16 pt-6">
      <header className="relative overflow-hidden rounded-[2rem] bg-gradient-to-b from-sky to-sky-100 p-6 sm:p-8">
        <FaintShape className="-right-24 -top-6" />
        <div className="relative flex flex-col gap-3">
          <div className="label !text-ink">{report.orgName} · Fund report</div>
          <h1>{report.fundName}</h1>
          <div className="text-sm text-ink">Every payment below was verified on the chain before it was counted.</div>
        </div>
      </header>

      <section className="rounded-3xl border border-stone bg-off p-5">
        {summary.ai && <div className="label mb-3 w-fit rounded-full bg-sky-100 px-3 py-1 !text-ink">Resumen generado con IA</div>}
        <p className="text-lg">{summary.text}</p>
      </section>

      <section className="grid grid-cols-1 gap-5 rounded-3xl border border-stone bg-off p-5 sm:grid-cols-2">
        {stat("Received", report.totals.incomeUnits)}
        {stat("Paid", report.totals.paidUnits)}
        {stat("Reserved by open requests", report.totals.pendingUnits)}
        {stat("Balance", report.totals.balanceUnits)}
        <div className="rounded-2xl bg-lime p-4 text-ink sm:col-span-2">{stat("Free to request", report.totals.freeUnits, true)}</div>
      </section>

      <section className="flex flex-col gap-3">
        <h2>Spending by category</h2>
        {report.categories.length === 0 && <EmptyState title="No spending yet">Categories appear here as soon as the first payment is verified.</EmptyState>}
        {report.categories.map((c) => (
          <div key={c.category} className="flex flex-wrap items-baseline justify-between gap-2 rounded-2xl border border-stone bg-off p-4 text-sm">
            <span className="font-medium">{c.category}</span>
            <span className="tabular">Paid {money(c.paidUnits)}{BigInt(c.pendingUnits) > 0n ? ` · reserved ${money(c.pendingUnits)}` : ""}</span>
          </div>
        ))}
      </section>

      <section className="flex flex-col gap-3">
        <h2>Verified payments ({report.payments.length})</h2>
        {report.payments.length === 0 && <EmptyState title="No payments yet">A request counts as paid only after the transaction is checked on the chain.</EmptyState>}
        {report.payments.map((p) => (
          <div key={p.signature} className="flex flex-col gap-2 rounded-2xl border border-stone bg-off p-4 text-sm">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="tabular text-lg font-semibold tracking-tight">{money(p.amountUnits)}</span>
              <span className="inline-flex items-center gap-2 rounded-full bg-lime px-3 py-1 text-xs font-medium text-ink"><Shape fill="var(--color-ink)" width={16} />Paid · verified on-chain</span>
            </div>
            <div className="text-ink-500">{p.category} · verified {new Date(p.verifiedAt).toLocaleDateString()}</div>
            <a href={p.explorerUrl} target="_blank" rel="noreferrer" className="break-all text-ocean underline">Transaction {short(p.signature)}</a>
            <div className="break-all font-mono text-xs text-ink-500">Receipt SHA-256 {p.receiptSha256 ?? "none"}</div>
          </div>
        ))}
      </section>

      <section className="flex flex-col gap-3">
        <h2>Money received ({report.incomes.length})</h2>
        {report.incomes.map((i) => (
          <div key={i.signature} className="flex flex-wrap items-baseline justify-between gap-2 rounded-2xl border border-stone bg-off p-4 text-sm">
            <span className="tabular font-medium">{money(i.amountUnits)}</span>
            <a href={i.explorerUrl} target="_blank" rel="noreferrer" className="text-ocean underline">Transaction {short(i.signature)}</a>
          </div>
        ))}
      </section>

      <footer className="flex flex-col gap-3 border-t border-stone pt-6 text-xs text-ink-500">
        <Logo size={18} />
        <p>Every figure is computed from the organization&apos;s books. A payment counts as paid only after the server verified the transaction on the chain. Receipt files and personal details are not published.</p>
      </footer>
    </div>
  );
}
