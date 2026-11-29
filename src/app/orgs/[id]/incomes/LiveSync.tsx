"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "@/components/ui/Toaster";
import { useLocale, useT } from "@/i18n/client";
import { formatClock } from "@/lib/format";

const INTERVAL_MS = 10_000;

type Result = { inserted: number; fetched: number; cached: boolean; at: string } | { error: string };

/** Polls the sync endpoint every ~10 s while this screen is open and visible, plus a manual button. */
export default function LiveSync({ orgId }: { orgId: string }) {
  const router = useRouter();
  const [last, setLast] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const toast = useToast();
  const t = useT();
  const locale = useLocale();

  async function sync(): Promise<Result> {
    try {
      const res = await fetch(`/api/orgs/${orgId}/sync`, { method: "POST" });
      const body = (await res.json()) as Result & { error?: string };
      return res.ok ? body : { error: body.error ?? "Could not sync" };
    } catch {
      return { error: "Could not reach the server" };
    }
  }

  useEffect(() => {
    let stopped = false;
    const tick = async () => {
      if (stopped || inFlight.current || document.visibilityState !== "visible") return;
      inFlight.current = true;
      const r = await sync();
      inFlight.current = false;
      if (stopped) return;
      setLast(r);
      if ("inserted" in r && r.inserted > 0) { toast.success(r.inserted > 1 ? t("{n} new incomes found", { n: r.inserted }) : t("1 new income found")); router.refresh(); }
    };
    void tick();
    const id = setInterval(tick, INTERVAL_MS);
    return () => { stopped = true; clearInterval(id); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgId, router]);

  async function manual() {
    if (inFlight.current) return;
    setBusy(true);
    inFlight.current = true;
    const r = await sync();
    inFlight.current = false;
    setLast(r);
    setBusy(false);
    router.refresh();
  }

  return (
    <div className="flex flex-wrap items-center gap-3 text-sm">
      <button onClick={manual} disabled={busy} aria-busy={busy} className="btn btn-outline btn-sm">
        {busy ? t("Syncing...") : t("Sync now")}
      </button>
      <span className="inline-flex items-center gap-2 text-ink-500"><span aria-hidden="true" className={`h-2 w-2 rounded-full ${last && "error" in last ? "bg-danger" : "bg-ocean-400"}`} />
        {!last ? t("Checking the chain...") : "error" in last ? t(last.error)
          : last.inserted > 1 ? t("{n} new incomes found", { n: last.inserted }) : last.inserted === 1 ? t("1 new income found") : t("Up to date")}
        {last && "at" in last ? ` · ${formatClock(last.at, locale)}` : ""}
      </span>
    </div>
  );
}
