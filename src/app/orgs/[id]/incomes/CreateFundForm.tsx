"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "@/components/ui/Toaster";
import { useT } from "@/i18n/client";

export default function CreateFundForm({ orgId }: { orgId: string }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const toast = useToast();
  const t = useT();

  async function create() {
    setBusy(true); setError("");
    const res = await fetch(`/api/orgs/${orgId}/funds`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, description }),
    });
    const body = (await res.json()) as { error?: string };
    setBusy(false);
    if (!res.ok) { return setError(body.error ?? t("Could not create the fund")); }
    toast.success(t("Fund created"));
    setName(""); setDescription("");
    router.refresh();
  }

  return (
    <div className="card card-pad flex flex-col gap-3">
      <div className="label">{t("New fund")}</div>
      <div className="flex flex-col gap-2 sm:flex-row">
        <input value={name} onChange={(e) => setName(e.target.value)} aria-label={t("New fund name")} placeholder={t("New fund (e.g. Community event)")} className="input input-sm sm:min-w-0 sm:flex-1" />
        <input value={description} onChange={(e) => setDescription(e.target.value)} aria-label={t("Fund description")} placeholder={t("Description (optional)")} className="input input-sm sm:min-w-0 sm:flex-1" />
        <button onClick={create} disabled={!name.trim() || busy} className="btn btn-outline btn-sm w-full sm:w-auto" aria-busy={busy}>
          {busy ? t("Creating...") : t("Create fund")}
        </button>
      </div>
      {error && <p className="text-xs text-danger" role="alert">{error}</p>}
    </div>
  );
}
