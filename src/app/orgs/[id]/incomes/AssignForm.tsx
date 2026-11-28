"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function AssignForm({ orgId, incomeId, funds }: { orgId: string; incomeId: string; funds: { id: string; name: string }[] }) {
  const router = useRouter();
  const [fundId, setFundId] = useState("");
  const [payer, setPayer] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function assign() {
    setBusy(true); setError("");
    const res = await fetch(`/api/orgs/${orgId}/incomes/${incomeId}/assign`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ fundId, payerLabel: payer }),
    });
    const body = (await res.json()) as { error?: string };
    setBusy(false);
    if (!res.ok) return setError(body.error ?? "Could not assign");
    router.refresh();
  }

  if (!funds.length) return <p className="text-xs text-ink-500">Create a fund first to assign this income.</p>;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        <select value={fundId} onChange={(e) => setFundId(e.target.value)} className="rounded-full border border-stone bg-off px-4 py-2 text-sm">
          <option value="">Fund...</option>
          {funds.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
        </select>
        <input value={payer} onChange={(e) => setPayer(e.target.value)} placeholder="Who paid? (optional, e.g. Acme Sponsor)" className="min-w-0 flex-1 rounded-full border border-stone bg-off px-4 py-2 text-sm" />
        <button onClick={assign} disabled={!fundId || busy} className="rounded-full bg-lime px-4 py-2 text-sm font-medium text-ink disabled:opacity-40">
          {busy ? "Assigning..." : "Assign"}
        </button>
      </div>
      {error && <p className="text-xs text-danger">{error}</p>}
    </div>
  );
}
