"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function PublicToggle({ orgId, fundId, initial, isAdmin }: { orgId: string; fundId: string; initial: boolean; isAdmin: boolean }) {
  const router = useRouter();
  const [isPublic, setIsPublic] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const link = typeof window === "undefined" ? `/r/${fundId}` : `${window.location.origin}/r/${fundId}`;

  async function change(next: boolean) {
    setBusy(true); setError("");
    const res = await fetch(`/api/orgs/${orgId}/funds/${fundId}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ publicReport: next }) });
    const body = (await res.json()) as { error?: string };
    setBusy(false);
    if (!res.ok) return setError(body.error ?? "Could not change it");
    setIsPublic(next);
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-2 rounded-3xl border border-stone bg-off p-4 text-sm">
      <div className="font-medium">Public report: {isPublic ? "on" : "off"}</div>
      <p className="text-ink-500">When it is on, anyone with the link can read this report: totals, categories, transaction links and receipt hashes. It never shows receipt files, names, concepts, providers or wallet addresses of people.</p>
      {isPublic && <a className="break-all text-ocean underline" href={`/r/${fundId}`} target="_blank" rel="noreferrer">{link}</a>}
      {isAdmin && (
        <button onClick={() => change(!isPublic)} disabled={busy} className="w-fit rounded-full bg-lime px-4 py-2 font-medium text-ink disabled:opacity-40">
          {busy ? "Saving..." : isPublic ? "Make private" : "Make public"}
        </button>
      )}
      {error && <p className="text-red-700">{error}</p>}
    </div>
  );
}
