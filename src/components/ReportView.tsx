import { formatUnits } from "@/domain/money";
import type { PublicReport } from "@/server/publicReport";

const short = (s: string) => `${s.slice(0, 6)}…${s.slice(-6)}`;

/** Presentational only: it renders what it is given. The public page gives it the allowlisted PublicReport and nothing else. */
export default function ReportView({ report, summary }: { report: PublicReport; summary: { text: string; ai: boolean } }) {
  const money = (u: string) => `${formatUnits(u, report.asset.decimals)} ${report.asset.code} (${report.network})`;
  const stat = (label: string, value: string, strong = false) => (
    <div>
      <div className="font-mono text-xs uppercase tracking-widest text-ink-500">{label}</div>
      <div className={strong ? "text-xl font-semibold tracking-tight" : "font-medium"}>{money(value)}</div>
    </div>
  );
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 p-6">
      <header className="flex flex-col gap-1">
        <div className="font-mono text-xs uppercase tracking-widest text-ink-500">{report.orgName} · Fund report</div>
        <h1 className="text-4xl font-semibold tracking-tighter">{report.fundName}</h1>
      </header>

      <section className="rounded-3xl border border-stone bg-off p-4">
        {summary.ai && <div className="mb-2 w-fit rounded-full bg-sky-100 px-3 py-1 font-mono text-xs uppercase tracking-widest">Resumen generado con IA</div>}
        <p>{summary.text}</p>
      </section>

      <section className="grid grid-cols-2 gap-4 rounded-3xl border border-stone bg-off p-4 sm:grid-cols-3">
        {stat("Received", report.totals.incomeUnits)}
        {stat("Paid", report.totals.paidUnits)}
        {stat("Reserved", report.totals.pendingUnits)}
        {stat("Balance", report.totals.balanceUnits)}
        {stat("Free", report.totals.freeUnits, true)}
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="font-mono text-xs uppercase tracking-widest text-ink-500">Spending by category</h2>
        {report.categories.length === 0 && <p className="text-sm text-ink-500">No spending yet.</p>}
        {report.categories.map((c) => (
          <div key={c.category} className="flex flex-wrap items-baseline justify-between gap-2 rounded-2xl border border-stone bg-off p-3 text-sm">
            <span className="font-medium">{c.category}</span>
            <span>Paid {money(c.paidUnits)}{BigInt(c.pendingUnits) > 0n ? ` · reserved ${money(c.pendingUnits)}` : ""}</span>
          </div>
        ))}
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="font-mono text-xs uppercase tracking-widest text-ink-500">Verified payments ({report.payments.length})</h2>
        {report.payments.length === 0 && <p className="text-sm text-ink-500">No payments yet.</p>}
        {report.payments.map((p) => (
          <div key={p.signature} className="flex flex-col gap-1 rounded-2xl border border-stone bg-off p-3 text-sm">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="font-semibold">{money(p.amountUnits)}</span>
              <span className="text-ink-500">{p.category} · verified {new Date(p.verifiedAt).toLocaleDateString()}</span>
            </div>
            <a href={p.explorerUrl} target="_blank" rel="noreferrer" className="break-all text-ocean underline">Transaction {short(p.signature)}</a>
            <div className="break-all font-mono text-xs text-ink-500">Receipt SHA-256 {p.receiptSha256 ?? "none"}</div>
          </div>
        ))}
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="font-mono text-xs uppercase tracking-widest text-ink-500">Money received ({report.incomes.length})</h2>
        {report.incomes.map((i) => (
          <div key={i.signature} className="flex flex-wrap items-baseline justify-between gap-2 rounded-2xl border border-stone bg-off p-3 text-sm">
            <span className="font-medium">{money(i.amountUnits)}</span>
            <a href={i.explorerUrl} target="_blank" rel="noreferrer" className="text-ocean underline">Transaction {short(i.signature)}</a>
          </div>
        ))}
      </section>
      <p className="text-xs text-ink-500">Every figure is computed from the organization&apos;s books. Payments count as paid only after the server verified the transaction on the chain. Receipt files and personal details are not published.</p>
    </div>
  );
}
