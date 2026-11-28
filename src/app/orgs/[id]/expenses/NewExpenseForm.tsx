"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { EXPENSE_CATEGORIES } from "@/domain/categories";
import { formatUnits, parseDecimalToUnits } from "@/domain/money";
import { validateReceiptMeta } from "@/domain/receiptFile";
import { createSupabaseBrowser } from "@/lib/supabase/client";

type Fund = { id: string; name: string };
const field = "rounded-full border border-stone bg-off px-4 py-2 text-sm";
const label = "font-mono text-xs uppercase tracking-widest text-ink-500";

export default function NewExpenseForm({ orgId, funds, decimals, assetCode }: { orgId: string; funds: Fund[]; decimals: number; assetCode: string }) {
  const router = useRouter();
  const [fundId, setFundId] = useState("");
  const [concept, setConcept] = useState("");
  const [amount, setAmount] = useState("");
  const [payout, setPayout] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [provider, setProvider] = useState("");
  const [rAmount, setRAmount] = useState("");
  const [currency, setCurrency] = useState(assetCode);
  const [date, setDate] = useState("");
  const [category, setCategory] = useState("");
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState("");
  const [error, setError] = useState("");
  const [ai, setAi] = useState<{ state: "idle" | "reading" | "ok" | "off"; note: string; suggested: string[] }>({ state: "idle", note: "", suggested: [] });
  const [created, setCreated] = useState<{ expenseId: string; path: string } | null>(null);

  const units = (v: string) => { try { return v.trim() ? parseDecimalToUnits(v, decimals) : null; } catch { return null; } };
  const reqUnits = units(amount), recUnits = units(rAmount);
  const differs = reqUnits !== null && recUnits !== null && reqUnits !== recUnits;
  const ready = !!(fundId && concept.trim() && reqUnits && reqUnits > 0n && payout.trim() && file && provider.trim() && recUnits && recUnits > 0n && currency.trim() && date && category);

  // Optional help: the AI reads the file and PRE-FILLS the empty fields. Everything stays editable and any failure leaves the manual form as is.
  async function pickFile(f: File | null) {
    setFile(f);
    setAi({ state: "idle", note: "", suggested: [] });
    if (!f) return;
    setAi({ state: "reading", note: "Reading the receipt...", suggested: [] });
    try {
      const fd = new FormData();
      fd.set("file", f);
      const res = await fetch(`/api/orgs/${orgId}/receipts/read`, { method: "POST", body: fd, signal: AbortSignal.timeout(35_000) });
      const body = (await res.json()) as { status?: string; reason?: string; suggestion?: { provider: string; amountUnits: string; currency: string; date: string; category: string; confidence: number } };
      if (!res.ok || body.status !== "ok" || !body.suggestion) { setAi({ state: "off", note: body.reason ?? "Automatic reading is not available. Fill in the details by hand.", suggested: [] }); return; }
      const s = body.suggestion, filled: string[] = [];
      if (!provider.trim()) { setProvider(s.provider); filled.push("provider"); }
      if (!rAmount.trim()) { setRAmount(formatUnits(s.amountUnits, decimals)); filled.push("amount"); }
      if (!date) { setDate(s.date); filled.push("date"); }
      if (!category) { setCategory(s.category); filled.push("category"); }
      if (!currency.trim() || currency === assetCode) { setCurrency(s.currency); if (s.currency !== currency) filled.push("currency"); }
      setAi({ state: "ok", note: `Suggested by AI (confidence ${Math.round(s.confidence * 100)}%). Check every field against the receipt.`, suggested: filled });
    } catch {
      setAi({ state: "off", note: "Automatic reading did not respond. Fill in the details by hand.", suggested: [] });
    }
  }

  async function submit() {
    if (!file || !reqUnits || !recUnits) return;
    setBusy(true); setError("");
    try {
      validateReceiptMeta({ name: file.name, type: file.type, size: file.size });
      let c = created;
      if (!c) {
        setStep("Creating the request...");
        const res = await fetch(`/api/orgs/${orgId}/expenses`, {
          method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({
            fundId, concept, amountUnits: reqUnits.toString(), payoutAddress: payout.trim(),
            receipt: { fileName: file.name, fileType: file.type, fileSize: file.size, fields: { provider, amountUnits: recUnits.toString(), currency, date, category } },
          }),
        });
        const body = (await res.json()) as { expenseId?: string; path?: string; error?: string };
        if (!res.ok || !body.expenseId || !body.path) throw new Error(body.error ?? "Could not create the request");
        c = { expenseId: body.expenseId, path: body.path };
        setCreated(c);
      }
      setStep("Uploading the receipt...");
      const up = await createSupabaseBrowser().storage.from("receipts").upload(c.path, file, { contentType: file.type, upsert: false });
      if (up.error && !/already exists|duplicate/i.test(up.error.message)) throw new Error(`Upload failed: ${up.error.message}`);
      setStep("Checking the receipt on the server...");
      const fin = await fetch(`/api/orgs/${orgId}/expenses/${c.expenseId}/receipt`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ path: c.path }),
      });
      const done = (await fin.json()) as { error?: string };
      if (!fin.ok) throw new Error(done.error ?? "The receipt could not be verified");
      router.push(`/orgs/${orgId}/expenses/${c.expenseId}`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false); setStep("");
    }
  }

  return (
    <div className="flex flex-col gap-3 rounded-3xl border border-stone bg-off p-4">
      <h2 className="text-xl font-semibold tracking-tight">New spending request</h2>
      <select className={field} value={fundId} onChange={(e) => setFundId(e.target.value)}>
        <option value="">Fund...</option>
        {funds.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
      </select>
      <input className={field} placeholder="What is it for? (e.g. Venue for the community event)" value={concept} onChange={(e) => setConcept(e.target.value)} />
      <label className="flex flex-col gap-1"><span className={label}>Amount to pay ({assetCode} (devnet))</span>
        <input className={field} inputMode="decimal" placeholder="1000" value={amount} onChange={(e) => setAmount(e.target.value)} />
        {reqUnits !== null && <span className="text-xs text-ink-500">= {reqUnits.toString()} minimum units</span>}
      </label>
      <input className={`${field} font-mono text-xs`} placeholder="Wallet address to pay" value={payout} onChange={(e) => setPayout(e.target.value)} />

      <h3 className={`${label} mt-2`}>Receipt (JPG, PNG or PDF, max 5 MB)</h3>
      <input type="file" accept="image/jpeg,image/png,application/pdf" onChange={(e) => void pickFile(e.target.files?.[0] ?? null)} className="text-sm" />
      <p className="text-xs text-ink-500">We try to read the receipt for you. It is only a suggestion: type or correct the details exactly as the receipt says.</p>
      {ai.state !== "idle" && <p role="status" className="rounded-2xl bg-sky-100 p-3 text-sm">{ai.note}{ai.suggested.length > 0 && ` Filled: ${ai.suggested.join(", ")}.`}</p>}
      <input className={field} placeholder="Provider (who issued it)" value={provider} onChange={(e) => setProvider(e.target.value)} />
      <label className="flex flex-col gap-1"><span className={label}>Amount on the receipt</span>
        <input className={field} inputMode="decimal" placeholder="1000" value={rAmount} onChange={(e) => setRAmount(e.target.value)} />
        {recUnits !== null && <span className="text-xs text-ink-500">= {recUnits.toString()} minimum units</span>}
      </label>
      {differs && <p role="alert" className="rounded-2xl bg-lime-200 p-3 text-sm">The receipt amount ({rAmount} {currency}) is different from the amount you are asking to pay ({amount} {assetCode}). Check both before sending.</p>}
      <div className="flex flex-wrap gap-2">
        <input className={`${field} w-28`} placeholder="Currency" value={currency} onChange={(e) => setCurrency(e.target.value)} />
        <input className={field} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        <select className={field} value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">Category...</option>
          {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
      </div>
      {step && <p className="text-sm">{step}</p>}
      {error && <p className="break-words text-sm text-danger">{error}</p>}
      <button onClick={submit} disabled={!ready || busy} className="rounded-full bg-lime px-5 py-3 font-medium text-ink disabled:opacity-40">
        {busy ? "Working..." : created ? "Retry upload" : "Send request"}
      </button>
    </div>
  );
}
