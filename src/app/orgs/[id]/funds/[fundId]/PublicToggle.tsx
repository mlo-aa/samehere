"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "@/components/ui/Toaster";
import { useT } from "@/i18n/client";

export default function PublicToggle({ orgId, fundId, initial, isAdmin }: { orgId: string; fundId: string; initial: boolean; isAdmin: boolean }) {
  const router = useRouter();
  const [isPublic, setIsPublic] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const toast = useToast();
  const t = useT();
  const link = typeof window === "undefined" ? `/r/${fundId}` : `${window.location.origin}/r/${fundId}`;

  async function change(next: boolean) {
    setBusy(true); setError("");
    const res = await fetch(`/api/orgs/${orgId}/funds/${fundId}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ publicReport: next }) });
    const body = (await res.json()) as { error?: string };
    setBusy(false);
    if (!res.ok) { return setError(body.error ?? t("Could not change it")); }
    toast.success(next ? t("Public report is on") : t("Public report is off"));
    setIsPublic(next);
    router.refresh();
  }

  return (
    <div className="card card-pad flex flex-col gap-2 text-sm">
      <div className="flex items-center gap-2 font-medium"><span aria-hidden="true" className={`h-2.5 w-2.5 rounded-full ${isPublic ? "bg-ocean" : "bg-stone"}`} />{t("Public report")}: {isPublic ? t("on") : t("off")}</div>
      <p className="hint !text-sm">{t("When it is on, anyone with the link can read this report: totals, categories, transaction links and receipt hashes. It never shows receipt files, names, concepts, providers or wallet addresses of people.")}</p>
      {isPublic && <a className="link break-all" href={`/r/${fundId}`} target="_blank" rel="noreferrer">{link}</a>}
      {isAdmin && (
        <button onClick={() => change(!isPublic)} disabled={busy} className="btn btn-primary btn-sm w-fit" aria-busy={busy}>
          {busy ? t("Saving...") : isPublic ? t("Make private") : t("Make public")}
        </button>
      )}
      {error && <p className="text-danger">{error}</p>}
    </div>
  );
}
