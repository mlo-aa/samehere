"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "@/components/ui/Toaster";

export default function AssignForm({ orgId, incomeId, funds }: { orgId: string; incomeId: string; funds: { id: string; name: string }[] }) {
  const router = useRouter();
  const [fundId, setFundId] = useState("");
  const [payer, setPayer] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const toast = useToast();

  async function assign() {
    setBusy(true); setError("");
    const res = await fetch(`/api/orgs/${orgId}/incomes/${incomeId}/assign`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ fundId, payerLabel: payer }),
    });
    const body = (await res.json()) as { error?: string };
    setBusy(false);
    if (!res.ok) { toast.error(body.error ?? "Could not assign"); return setError(body.error ?? "Could not assign"); }
    toast.success("Income assigned to the fund");
    router.refresh();
  }

  if (!funds.length) return <p className="hint">Create a fund first to assign this income.</p>;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        <select value={fundId} onChange={(e) => setFundId(e.target.value)} aria-label="Fund" className="input input-sm !w-auto">
          <option value="">Fund...</option>
          {funds.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
        </select>
        <input value={payer} onChange={(e) => setPayer(e.target.value)} aria-label="Who paid?" placeholder="Who paid? (optional, e.g. Acme Sponsor)" className="input input-sm min-w-0 flex-1" />
        <button onClick={assign} disabled={!fundId || busy} className="btn btn-primary btn-sm" aria-busy={busy}>
          {busy ? "Assigning..." : "Assign"}
        </button>
      </div>
      {error && <p className="text-xs text-danger" role="alert">{error}</p>}
    </div>
  );
}
