"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

const INTERVAL_MS = 10_000;

type Result = { inserted: number; fetched: number; cached: boolean; at: string } | { error: string };

/** Polls the sync endpoint every ~10 s while this screen is open and visible, plus a manual button. */
export default function LiveSync({ orgId }: { orgId: string }) {
  const router = useRouter();
  const [last, setLast] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);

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
      if ("inserted" in r && r.inserted > 0) router.refresh();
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
      <button onClick={manual} disabled={busy} className="rounded-full border border-stone bg-off px-4 py-2 font-medium disabled:opacity-40">
        {busy ? "Syncing..." : "Sync now"}
      </button>
      <span className="text-ink-500">
        {!last ? "Checking the chain..." : "error" in last ? last.error
          : last.inserted > 0 ? `${last.inserted} new income${last.inserted > 1 ? "s" : ""} found` : "Up to date"}
        {last && "at" in last ? ` · ${new Date(last.at).toLocaleTimeString()}` : ""}
      </span>
    </div>
  );
}
