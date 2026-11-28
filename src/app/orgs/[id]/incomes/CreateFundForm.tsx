"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function CreateFundForm({ orgId }: { orgId: string }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function create() {
    setBusy(true); setError("");
    const res = await fetch(`/api/orgs/${orgId}/funds`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, description }),
    });
    const body = (await res.json()) as { error?: string };
    setBusy(false);
    if (!res.ok) return setError(body.error ?? "Could not create the fund");
    setName(""); setDescription("");
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="New fund (e.g. Community event)" className="min-w-0 flex-1 rounded-full border border-stone bg-off px-4 py-2 text-sm" />
        <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Description (optional)" className="min-w-0 flex-1 rounded-full border border-stone bg-off px-4 py-2 text-sm" />
        <button onClick={create} disabled={!name.trim() || busy} className="rounded-full bg-lime px-4 py-2 text-sm font-medium text-ink disabled:opacity-40">
          {busy ? "Creating..." : "Create fund"}
        </button>
      </div>
      {error && <p className="text-xs text-danger">{error}</p>}
    </div>
  );
}
