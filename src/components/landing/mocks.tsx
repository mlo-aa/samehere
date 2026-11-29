// Small, static pictures of the real screens used by the "How it works" scrollytelling. They are illustrations with example
// data (devnet), not live data. Animations are CSS and restart when `key` changes.
import { ApprovalStepper, Shape } from "@/components/BrandShapes";
import { useT } from "@/i18n/client";

const card = "rounded-3xl border border-stone bg-off p-5 text-ink shadow-2xl";

export function OrgMock() {
  const t = useT();
  return (
    <div className={`${card} mock-in flex flex-col gap-3`}>
      <div style={{ "--i": 0 } as React.CSSProperties}><div className="label">{t("Organization")}</div><div className="text-xl font-semibold tracking-tight">Orbit Community</div></div>
      <div style={{ "--i": 1 } as React.CSSProperties} className="flex items-center justify-between rounded-2xl bg-sky-100 px-4 py-3 text-sm"><span>{t("Approvals needed")}</span><b className="tabular">{t("2 of 3")}</b></div>
      <ul style={{ "--i": 2 } as React.CSSProperties} className="flex flex-col gap-2 text-sm">
        {["Admin A", "Admin B", "Admin C"].map((n) => (
          <li key={n} className="flex items-center justify-between rounded-2xl border border-stone px-4 py-2"><span>{n}</span><span className="font-mono text-xs text-ink-500">{t("multisig member")}</span></li>
        ))}
      </ul>
      <p style={{ "--i": 3 } as React.CSSProperties} className="text-xs text-ink-500">{t("The shared account lives on Solana. No single person can move the money.")}</p>
    </div>
  );
}

export function ReceiptMock() {
  const t = useT();
  const row = (label: string, value: string, d: number) => (
    <div className="flex items-baseline justify-between gap-3 border-b border-stone py-2 last:border-0"><span className="label">{label}</span><span className="type text-right text-sm font-medium" style={{ "--d": `${d}ms` } as React.CSSProperties}>{value}</span></div>
  );
  return (
    <div className={`${card} flex flex-col gap-3`}>
      <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between"><div className="label">{t("New spending request")}</div><span className="pop whitespace-nowrap rounded-full bg-lime px-3 py-1 text-xs font-medium" style={{ "--d": "1900ms" } as React.CSSProperties}>{t("Suggested by AI · 96%")}</span></div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl border border-dashed border-stone bg-sky-100 px-4 py-3 text-sm"><Shape width={28} fill="var(--color-ocean)" /><span className="whitespace-nowrap">venue-receipt.pdf</span><span className="whitespace-nowrap font-mono text-xs text-ink-500 sm:ml-auto">SHA-256 a4f1…9c2e</span></div>
      <div>
        {row(t("Provider"), "Venue Demo SA", 300)}
        {row(t("Amount"), "1,000 USDC", 700)}
        {row(t("Date"), "2026-01-15", 1100)}
        {row(t("Category"), t("venue"), 1500)}
      </div>
      <p className="text-xs text-ink-500">{t("Every field is a suggestion. A person checks it and can edit it.")}</p>
    </div>
  );
}

export function PayMock() {
  const t = useT();
  const d = (ms: number) => ({ "--d": `${ms}ms` }) as React.CSSProperties;
  return (
    <div className={`${card} flex flex-col gap-3`}>
      <div className="flex flex-col items-start gap-1 sm:flex-row sm:items-center sm:justify-between"><div className="label whitespace-nowrap">{t("Proposal · 2 of 3").replace(/2 of 3/, "2\u00a0of\u00a03").replace(/2 de 3/, "2\u00a0de\u00a03")}</div><span className="tabular font-semibold">1,000 USDC (devnet)</span></div>
      <div className="flex gap-2" role="img" aria-label={t("2 of 3 approvals, executed")}>
        {[0, 1, 2].map((i) => <span key={i} className="shape-fill" style={d(200 + i * 450)}><Shape width={44} fill={i === 2 ? "var(--color-lime)" : "var(--color-ink)"} /></span>)}
      </div>
      <div className="flex flex-wrap gap-2 text-sm">
        <span className="pop rounded-full bg-sky-100 px-3 py-1" style={d(300)}>{t("Admin A approved")}</span>
        <span className="pop rounded-full bg-sky-100 px-3 py-1" style={d(750)}>{t("Admin B approved")}</span>
      </div>
      <div className="pop flex flex-col items-start gap-1 rounded-2xl bg-ink px-4 py-3 text-white sm:flex-row sm:items-center sm:justify-between" style={d(1500)}>
        <span className="inline-flex items-center gap-2 whitespace-nowrap text-sm font-medium"><Shape width={18} fill="#fff" />{t("Paid · verified on-chain")}</span>
        <span className="font-mono text-xs text-white/70">Tx 5Ax1…7xsz</span>
      </div>
      <div className="sr-only"><ApprovalStepper total={3} approved={2} executed label={t("2 of 3 approvals, executed")} /></div>
    </div>
  );
}
