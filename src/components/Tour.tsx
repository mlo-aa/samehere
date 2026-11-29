"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useT } from "@/i18n/client";

// A short first-run tour (5 steps). Dismissible; "done" is saved in localStorage so it only opens by itself once. It can be reopened
// from "Take the tour". No spotlight or measuring: a card that explains the screens in the order people use them.
const KEY = "samehere.tour.v1";
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());
const read = () => { if (closedThisSession) return true; try { return window.localStorage.getItem(KEY) === "done"; } catch { return false; } };
const subscribe = (cb: () => void) => { listeners.add(cb); window.addEventListener("storage", cb); return () => { listeners.delete(cb); window.removeEventListener("storage", cb); }; };
// If localStorage fails (private mode, blocked storage) the tour must still close: this in-memory flag hides it until a reload.
let closedThisSession = false;
const write = () => { closedThisSession = true; try { window.localStorage.setItem(KEY, "done"); } catch { /* private mode: it shows again after a reload */ } notify(); };
const REOPEN = "samehere:tour";

/** Test hook: forgets the in-memory "closed" flag, as a page reload would. */
export const resetTourSession = () => { closedThisSession = false; notify(); };

export function TourButton({ className = "" }: { className?: string }) {
  const t = useT();
  return <button type="button" onClick={() => window.dispatchEvent(new Event(REOPEN))} className={className}>{t("Take the tour")}</button>;
}

export default function Tour() {
  const t = useT();
  const dismissed = useSyncExternalStore(subscribe, read, () => true); // on the server it counts as dismissed: nothing flashes
  const [reopened, setReopened] = useState(false);
  const [step, setStep] = useState(0);
  const opener = useRef<HTMLElement | null>(null);   // who opened it: focus goes back there when it closes
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const open = () => {
      if (!opener.current) opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      closedThisSession = false; setStep(0); setReopened(true); notify();
    };
    window.addEventListener(REOPEN, open);
    return () => window.removeEventListener(REOPEN, open);
  }, []);
  const close = useCallback(() => {
    setReopened(false); write();
    const back = opener.current && opener.current.isConnected ? opener.current : document.querySelector<HTMLElement>("main");
    opener.current = null;
    if (back) { if (!back.hasAttribute("tabindex") && back.tagName === "MAIN") back.setAttribute("tabindex", "-1"); back.focus({ preventScroll: true }); }
  }, []);
  const visible = !(dismissed && !reopened);
  // Opening (first run or reopened): focus the step title, so keyboard and screen reader users land in the tour. No focus trap: it does not block the page.
  useEffect(() => { if (visible) title.current?.focus({ preventScroll: true }); }, [visible]);
  useEffect(() => {
    if (!visible) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [visible, close]);

  const steps = [
    { title: t("Welcome to samehere"), body: t("Each organization has its own shared account, funds and people. This is the place to see what needs attention.") },
    { title: t("Incomes and funds"), body: t("Deposits to the shared account show up as incomes. Assign each one to a fund so it can be spent.") },
    { title: t("Requests"), body: t("Anyone can ask for money with a receipt. AI reads the receipt, and a person confirms the details.") },
    { title: t("Approvals and payment"), body: t("Admins approve with their wallet. When enough have approved, the payment is executed and the server checks it on-chain. Only then it shows as Paid.") },
    { title: t("Public report"), body: t("A fund can publish a read-only report with totals and transactions. Names and files stay private.") },
  ];
  if (!visible) return null;
  const last = step === steps.length - 1;
  const s = steps[step];
  return (
    <section role="dialog" aria-label={t("Quick tour")} className="tour card fixed inset-x-3 bottom-3 z-50 flex flex-col gap-3 p-5 shadow-[var(--shadow-lift)] sm:inset-x-auto sm:bottom-6 sm:right-6 sm:w-96">
      <div className="flex items-center justify-between gap-3">
        <span className="label">{t("Step {n} of {total}", { n: step + 1, total: steps.length })}</span>
        <button type="button" onClick={close} className="text-sm text-ink-500 underline underline-offset-4 hover:text-ink">{t("Skip tour")}</button>
      </div>
      <div className="flex gap-1.5" aria-hidden="true">{steps.map((_, i) => <span key={i} className={`h-1.5 flex-1 rounded-full ${i <= step ? "bg-ocean" : "bg-sky-100"}`} />)}</div>
      {/* polite live region: moving to the next step is announced without stealing focus */}
      <div aria-live="polite" className="flex flex-col gap-3">
        <h2 ref={title} tabIndex={-1} className="text-xl font-semibold tracking-tight outline-none">{s.title}</h2>
        <p className="text-sm text-ink-500">{s.body}</p>
      </div>
      <div className="mt-1 flex justify-between gap-2">
        <button type="button" onClick={() => setStep((n) => Math.max(0, n - 1))} disabled={step === 0} className="btn btn-outline btn-sm">{t("Back")}</button>
        <button type="button" onClick={() => (last ? close() : setStep((n) => n + 1))} className="btn btn-ocean btn-sm">{last ? t("Done") : t("Next")}</button>
      </div>
    </section>
  );
}
