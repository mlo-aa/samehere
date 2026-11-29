"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "@/components/ui/Toaster";
import { useT } from "@/i18n/client";

export default function AssignForm({ orgId, incomeId, funds }: { orgId: string; incomeId: string; funds: { id: string; name: string }[] }) {
  const router = useRouter();
  const [fundId, setFundId] = useState("");
  const [payer, setPayer] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const toast = useToast();
  const t = useT();

  async function assign() {
    setBusy(true); setError("");
    const res = await fetch(`/api/orgs/${orgId}/incomes/${incomeId}/assign`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ fundId, payerLabel: payer }),
    });
    const body = (await res.json()) as { error?: string };
    setBusy(false);
    if (!res.ok) { return setError(body.error ?? t("Could not assign")); }
    toast.success(t("Income assigned to the fund"));
    router.refresh();
  }

  if (!funds.length) return <p className="hint">{t("Create a fund first to assign this income.")}</p>;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-col gap-2 sm:flex-row">
        <select value={fundId} onChange={(e) => setFundId(e.target.value)} aria-label={t("Fund")} className="input input-sm sm:!w-auto">
          <option value="">{t("Fund...")}</option>
          {funds.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
        </select>
        <input value={payer} onChange={(e) => setPayer(e.target.value)} aria-label={t("Who paid?")} placeholder={t("Who paid? (optional, e.g. Acme Sponsor)")} className="input input-sm sm:min-w-0 sm:flex-1" />
        <button onClick={assign} disabled={!fundId || busy} className="btn btn-ocean btn-sm w-full sm:w-auto" aria-busy={busy}>
          {busy ? t("Assigning...") : t("Assign")}
        </button>
      </div>
      {error && <p className="text-xs text-danger" role="alert">{error}</p>}
    </div>
  );
}
