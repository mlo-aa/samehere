"use client";

// The five screens of the "How it works" story. They are drawings of the real screens with example data (testnet), not live data.
// Everything is rendered in its final state; the CSS in src/styles/story.css animates it while its step is active. Light glass cards,
// ink text, the palette's blue / lilac / mint washes: the same vocabulary as the app.
import { useEffect, useRef } from "react";
import { Shape } from "@/components/BrandShapes";
import { useT } from "@/i18n/client";

const v = (o: Record<string, string | number>) => o as unknown as React.CSSProperties;
const frame = "glass-card tex w-full max-w-[26rem] p-4 text-ink sm:p-6 lg:max-w-[31rem] lg:p-8";

/** Counts up while its step is active. The server and no-JS render shows the final number. */
function AnimatedNumber({ to, active, format }: { to: number; active: boolean; format: (n: number) => string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!active || window.matchMedia("(prefers-reduced-motion: reduce)").matches) { el.textContent = format(to); return; }
    let raf = 0;
    const t0 = performance.now();
    const step = (now: number) => {
      const p = Math.min(1, (now - t0) / 1100);
      el.textContent = format(Math.round(to * (1 - Math.pow(1 - p, 3))));
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [active, to, format]);
  return <span ref={ref}>{format(to)}</span>;
}
const usd = (n: number) => n.toLocaleString("en-US");

const Chip = ({ children, className = "" }: { children: React.ReactNode; className?: string }) => <span className={`chip whitespace-nowrap !bg-white/80 ring-1 ring-white ${className}`}>{children}</span>;

/** 1. The community receives USDC. */
export function BalanceMock({ active }: { active: boolean }) {
  const t = useT();
  return (
    <div className={`${frame} glass-aurora flex flex-col gap-4`}>
      <div className="flex items-center justify-between gap-2"><span className="label">{t("Community balance")}</span><Chip>{t("Stellar testnet")}</Chip></div>
      <div>
        <div className="tabular font-heading text-5xl font-semibold tracking-[-0.045em] sm:text-6xl"><AnimatedNumber to={3000} active={active} format={usd} /> <span className="text-2xl text-ink-500 sm:text-3xl">USDC</span></div>
        <div className="hint mt-1">{t("Free to request")}</div>
      </div>
      <div className="sm-in flex items-center justify-between gap-3 rounded-2xl border border-white/80 bg-white/75 px-4 py-3 text-sm backdrop-blur" style={v({ "--d": "500ms" })}>
        <span className="flex min-w-0 flex-col"><b className="truncate">{t("Orbit Labs (sponsor)")}</b><span className="hint">{t("Deposit received")}</span></span>
        <b className="tabular whitespace-nowrap text-ocean-900">+3,000 USDC</b>
      </div>
      <div className="sm-in flex flex-col gap-1.5 text-sm" style={v({ "--d": "900ms" })}>
        <div className="flex justify-between"><span>{t("Assigned to fund")}: <b>Community Event</b></span><b className="tabular">100%</b></div>
        <div className="meter"><span className="sm-grow" style={v({ "--w": "100%", "--d": "1000ms" })} /></div>
      </div>
    </div>
  );
}

/** 2. Someone asks, with a receipt. */
export function RequestMock() {
  const t = useT();
  const row = (name: string, amount: string, status: string, tone: string) => (
    <li className="flex items-center justify-between gap-3 rounded-2xl border border-white/70 bg-white/60 px-4 py-2.5 text-sm"><span className="min-w-0 truncate font-medium">{name}</span><span className="flex items-center gap-2"><b className="tabular whitespace-nowrap">{amount}</b><span className={`chip !text-[11px] ${tone}`}>{status}</span></span></li>
  );
  return (
    <div className={`${frame} glass-blue flex flex-col gap-3`}>
      <div className="flex items-center justify-between gap-2"><span className="label">{t("Spending requests")}</span><Chip className="sm-pop" >{t("1 new")}</Chip></div>
      <ul className="flex flex-col gap-2">
        {row(t("Merch for the meetup"), "120", t("Paid"), "")}
        {row(t("Design work"), "250", t("Paid"), "")}
      </ul>
      <div className="sm-in flex flex-col gap-2 rounded-2xl border border-ocean-400/60 bg-white p-3 shadow-[var(--shadow-soft)]" style={v({ "--d": "400ms" })}>
        <div className="flex items-center justify-between gap-2 text-sm"><b>{t("Venue deposit")}</b><b className="tabular whitespace-nowrap">1,000 USDC</b></div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-dashed border-sky bg-sky-100 px-3 py-2 text-xs"><Shape width={22} fill="var(--color-ocean)" /><span className="whitespace-nowrap">venue-receipt.pdf</span><span className="whitespace-nowrap font-mono text-ink-500">SHA-256 a4f1…9c2e</span></div>
        <div className="flex flex-wrap items-center gap-2"><span className="chip sm-pop !bg-lime-200" style={v({ "--d": "1100ms" })}>{t("Suggested by AI · 96%")}</span><span className="chip chip-warn !text-[11px]">{t("Requested")}</span></div>
      </div>
    </div>
  );
}

/** 3. Two of three approve. */
export function ApprovalsMock() {
  const t = useT();
  const member = (name: string, state: "yes" | "wait", d: number) => (
    <li className="flex items-center justify-between gap-3 rounded-2xl border border-white/70 bg-white/65 px-3 py-2 text-sm">
      <span className="flex items-center gap-3"><span aria-hidden="true" className={`grid h-9 w-9 place-items-center rounded-full text-xs font-semibold ${state === "yes" ? "bg-ocean text-white" : "bg-stone text-ink-500"}`}>{name[0]}</span>{name}</span>
      {state === "yes"
        ? <span className="chip sm-pop whitespace-nowrap !bg-sky-100" style={v({ "--d": `${d}ms` })}><Shape width={14} fill="var(--color-ocean)" />{t("Approved")}</span>
        : <span className="chip whitespace-nowrap !bg-white text-ink-500 ring-1 ring-stone">{t("Waiting")}</span>}
    </li>
  );
  return (
    <div className={`${frame} glass-lilac flex flex-col gap-4`}>
      <div className="flex items-center justify-between gap-2"><span className="label">{t("Venue deposit")}</span><b className="tabular whitespace-nowrap">1,000 USDC</b></div>
      <ul className="flex flex-col gap-2">{member("Ana", "yes", 300)}{member("Bruno", "yes", 1000)}{member("Caro", "wait", 0)}</ul>
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between text-sm"><span>{t("Approvals needed")}</span><b className="tabular">{t("2 of 3")}</b></div>
        <div className="meter"><span className="sm-grow" style={v({ "--w": "66.6%", "--d": "300ms" })} /></div>
      </div>
      <div className="sm-pop flex items-center gap-2 rounded-2xl bg-ink px-4 py-2.5 text-sm font-medium text-white" style={v({ "--d": "1600ms" })}><Shape width={16} fill="#fff" />{t("Threshold reached. Ready to pay.")}</div>
    </div>
  );
}

/** 4. The payment goes out on Stellar. */
export function PayMock() {
  const t = useT();
  return (
    <div className={`${frame} glass-mint flex flex-col gap-4`}>
      <div className="flex items-center justify-between gap-2"><span className="label">{t("Payment")}</span><Chip>{t("Stellar testnet")}</Chip></div>
      <div className="grid grid-cols-[auto_1fr_auto] items-center gap-3 text-sm">
        <span className="rounded-2xl border border-white/80 bg-white/75 px-2.5 py-2 text-xs font-medium sm:px-3 sm:text-sm">{t("Shared account")}</span>
        <span className="sm-line" aria-hidden="true"><i className="sm-dot" /></span>
        <span className="rounded-2xl border border-white/80 bg-white/75 px-2.5 py-2 text-xs font-medium sm:px-3 sm:text-sm">Venue Demo SA</span>
      </div>
      <div className="tabular font-heading text-4xl font-semibold tracking-[-0.04em] sm:text-5xl">1,000 <span className="text-xl text-ink-500">USDC</span></div>
      <div className="grid">
        <span className="sm-out sm-pulse col-start-1 row-start-1 inline-flex w-fit items-center gap-2 self-start rounded-full bg-white px-3 py-1.5 text-sm font-medium ring-1 ring-sky" style={v({ "--d": "1600ms" })}>{t("Sending on Stellar…")}</span>
        <span className="sm-pop col-start-1 row-start-1 inline-flex w-fit items-center gap-2 self-start rounded-full bg-ink px-4 py-2 text-sm font-medium text-white" style={v({ "--d": "1900ms" })}><Shape width={16} fill="#fff" />{t("Paid · verified on-chain")}</span>
      </div>
      <div className="sm-in font-mono text-xs text-ink-500" style={v({ "--d": "2000ms" })}>Tx 7c91…e04b</div>
    </div>
  );
}

/** 5. Everything is traceable. */
export function ReportMock() {
  const t = useT();
  const tile = (label: string, n: string, d: number) => (
    <div className="sm-in rounded-2xl border border-white/80 bg-white/70 p-3" style={v({ "--d": `${d}ms` })}><div className="label !text-[10px]">{label}</div><div className="tabular font-heading text-2xl font-semibold tracking-[-0.04em]">{n}</div></div>
  );
  return (
    <div className={`${frame} glass-aurora flex flex-col gap-4`}>
      <div className="flex items-center justify-between gap-2"><span className="label">{t("Public report")}</span><Chip>{t("Public link: on")}</Chip></div>
      <div className="grid grid-cols-3 gap-2">{tile(t("Received"), "3,000", 0)}{tile(t("Paid"), "1,000", 150)}{tile(t("Free"), "2,000", 300)}</div>
      <div className="flex flex-col gap-1.5 text-sm">
        <div className="flex justify-between"><span>{t("venue")}</span><b className="tabular">1,000</b></div>
        <div className="meter"><span className="sm-grow" style={v({ "--w": "100%", "--d": "400ms" })} /></div>
      </div>
      <ul className="sm-in flex flex-col gap-1.5 rounded-2xl border border-white/80 bg-white/70 p-3 font-mono text-xs text-ink-500" style={v({ "--d": "800ms" })}>
        <li className="flex justify-between gap-3"><span>{t("Receipt fingerprint")}</span><span className="text-ink">a4f1…9c2e</span></li>
        <li className="flex justify-between gap-3"><span>{t("Transaction")}</span><span className="text-ink">7c91…e04b</span></li>
      </ul>
    </div>
  );
}
