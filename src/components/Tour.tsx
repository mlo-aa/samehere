"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { useT } from "@/i18n/client";

// A short first-run tour (5 steps). Dismissible; "done" is saved in localStorage so it only opens by itself once. It can be reopened
// from "Take the tour". No spotlight or measuring: a card that explains the screens in the order people use them.
const KEY = "samehere.tour.v1";
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());
const read = () => { try { return window.localStorage.getItem(KEY) === "done"; } catch { return false; } };
const subscribe = (cb: () => void) => { listeners.add(cb); window.addEventListener("storage", cb); return () => { listeners.delete(cb); window.removeEventListener("storage", cb); }; };
const write = () => { try { window.localStorage.setItem(KEY, "done"); } catch { /* private mode: it will simply show again */ } notify(); };
const REOPEN = "samehere:tour";

export function TourButton({ className = "" }: { className?: string }) {
  const t = useT();
  return <button type="button" onClick={() => window.dispatchEvent(new Event(REOPEN))} className={className}>{t("Take the tour")}</button>;
}

export default function Tour() {
  const t = useT();
  const dismissed = useSyncExternalStore(subscribe, read, () => true); // on the server it counts as dismissed: nothing flashes
  const [reopened, setReopened] = useState(false);
  const [step, setStep] = useState(0);
  useEffect(() => {
    const open = () => { setStep(0); setReopened(true); };
    window.addEventListener(REOPEN, open);
    return () => window.removeEventListener(REOPEN, open);
  }, []);
  const close = useCallback(() => { setReopened(false); write(); }, []);

  const steps = [
    { title: t("Welcome to samehere"), body: t("Each organization has its own shared account, funds and people. This is the place to see what needs attention.") },
    { title: t("Incomes and funds"), body: t("Deposits to the shared account show up as incomes. Assign each one to a fund so it can be spent.") },
    { title: t("Requests"), body: t("Anyone can ask for money with a receipt. AI reads the receipt, and a person confirms the details.") },
    { title: t("Approvals and payment"), body: t("Admins approve with their wallet. When enough have approved, the payment is executed and the server checks it on-chain. Only then it shows as Paid.") },
    { title: t("Public report"), body: t("A fund can publish a read-only report with totals and transactions. Names and files stay private.") },
  ];
  if (dismissed && !reopened) return null;
  const last = step === steps.length - 1;
  const s = steps[step];
  return (
    <section role="dialog" aria-label={t("Quick tour")} className="tour card fixed inset-x-3 bottom-3 z-50 flex flex-col gap-3 p-5 shadow-[var(--shadow-lift)] sm:inset-x-auto sm:bottom-6 sm:right-6 sm:w-96">
      <div className="flex items-center justify-between gap-3">
        <span className="label">{t("Step {n} of {total}", { n: step + 1, total: steps.length })}</span>
        <button type="button" onClick={close} className="text-sm text-ink-500 underline underline-offset-4 hover:text-ink">{t("Skip tour")}</button>
      </div>
      <div className="flex gap-1.5" aria-hidden="true">{steps.map((_, i) => <span key={i} className={`h-1.5 flex-1 rounded-full ${i <= step ? "bg-ocean" : "bg-sky-100"}`} />)}</div>
      <h2 className="text-xl font-semibold tracking-tight">{s.title}</h2>
      <p className="text-sm text-ink-500">{s.body}</p>
      <div className="mt-1 flex justify-between gap-2">
        <button type="button" onClick={() => setStep((n) => Math.max(0, n - 1))} disabled={step === 0} className="btn btn-outline btn-sm">{t("Back")}</button>
        <button type="button" onClick={() => (last ? close() : setStep((n) => n + 1))} className="btn btn-ocean btn-sm">{last ? t("Done") : t("Next")}</button>
      </div>
    </section>
  );
}
