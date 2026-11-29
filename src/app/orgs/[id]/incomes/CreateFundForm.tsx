"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "@/components/ui/Toaster";

export default function CreateFundForm({ orgId }: { orgId: string }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const toast = useToast();

  async function create() {
    setBusy(true); setError("");
    const res = await fetch(`/api/orgs/${orgId}/funds`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, description }),
    });
    const body = (await res.json()) as { error?: string };
    setBusy(false);
    if (!res.ok) { toast.error(body.error ?? "Could not create the fund"); return setError(body.error ?? "Could not create the fund"); }
    toast.success("Fund created");
    setName(""); setDescription("");
    router.refresh();
  }

  return (
    <div className="card card-pad flex flex-col gap-3">
      <div className="label">New fund</div>
      <div className="flex flex-wrap gap-2">
        <input value={name} onChange={(e) => setName(e.target.value)} aria-label="New fund name" placeholder="New fund (e.g. Community event)" className="input input-sm min-w-0 flex-1" />
        <input value={description} onChange={(e) => setDescription(e.target.value)} aria-label="Fund description" placeholder="Description (optional)" className="input input-sm min-w-0 flex-1" />
        <button onClick={create} disabled={!name.trim() || busy} className="btn btn-primary btn-sm" aria-busy={busy}>
          {busy ? "Creating..." : "Create fund"}
        </button>
      </div>
      {error && <p className="text-xs text-danger" role="alert">{error}</p>}
    </div>
  );
}
