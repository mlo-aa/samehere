"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { EXPENSE_CATEGORIES } from "@/domain/categories";
import { formatUnits, parseDecimalToUnits } from "@/domain/money";
import { validateReceiptMeta } from "@/domain/receiptFile";
import { createSupabaseBrowser } from "@/lib/supabase/client";
import { useToast } from "@/components/ui/Toaster";
import { useT } from "@/i18n/client";
import { Shape } from "@/components/BrandShapes";

type Fund = { id: string; name: string };
const field = "input input-sm";
const label = "label";

export default function NewExpenseForm({ orgId, funds, decimals, assetCode }: { orgId: string; funds: Fund[]; decimals: number; assetCode: string }) {
  const router = useRouter();
  const toast = useToast();
  const t = useT();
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
    setAi({ state: "reading", note: t("Reading the receipt..."), suggested: [] });
    try {
      const fd = new FormData();
      fd.set("file", f);
      const res = await fetch(`/api/orgs/${orgId}/receipts/read`, { method: "POST", body: fd, signal: AbortSignal.timeout(35_000) });
      const body = (await res.json()) as { status?: string; reason?: string; suggestion?: { provider: string; amountUnits: string; currency: string; date: string; category: string; confidence: number } };
      if (!res.ok || body.status !== "ok" || !body.suggestion) { setAi({ state: "off", note: t(body.reason ?? "Automatic reading is not available. Fill in the details by hand."), suggested: [] }); toast.info(t("Automatic reading is not available for this file. Fill in the details by hand.")); return; }
      const s = body.suggestion, filled: string[] = [];
      if (!provider.trim()) { setProvider(s.provider); filled.push(t("provider")); }
      if (!rAmount.trim()) { setRAmount(formatUnits(s.amountUnits, decimals)); filled.push(t("amount")); }
      if (!date) { setDate(s.date); filled.push(t("date")); }
      if (!category) { setCategory(s.category); filled.push(t("category")); }
      if (!currency.trim() || currency === assetCode) { setCurrency(s.currency); if (s.currency !== currency) filled.push(t("currency")); }
      toast.success(t("Receipt read. Check every field."));
      setAi({ state: "ok", note: t("Suggested by AI (confidence {pct}%). Check every field against the receipt.", { pct: Math.round(s.confidence * 100) }), suggested: filled });
    } catch {
      setAi({ state: "off", note: t("Automatic reading did not respond. Fill in the details by hand."), suggested: [] });
      toast.info(t("Automatic reading did not respond. Fill in the details by hand."));
    }
  }

  async function submit() {
    if (!file || !reqUnits || !recUnits) return;
    setBusy(true); setError("");
    try {
      validateReceiptMeta({ name: file.name, type: file.type, size: file.size });
      let c = created;
      if (!c) {
        setStep(t("Creating the request..."));
        const res = await fetch(`/api/orgs/${orgId}/expenses`, {
          method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({
            fundId, concept, amountUnits: reqUnits.toString(), payoutAddress: payout.trim(),
            receipt: { fileName: file.name, fileType: file.type, fileSize: file.size, fields: { provider, amountUnits: recUnits.toString(), currency, date, category } },
          }),
        });
        const body = (await res.json()) as { expenseId?: string; path?: string; error?: string };
        if (!res.ok || !body.expenseId || !body.path) throw new Error(t(body.error ?? "Could not create the request"));
        c = { expenseId: body.expenseId, path: body.path };
        setCreated(c);
      }
      setStep(t("Uploading the receipt..."));
      const up = await createSupabaseBrowser().storage.from("receipts").upload(c.path, file, { contentType: file.type, upsert: false });
      if (up.error && !/already exists|duplicate/i.test(up.error.message)) throw new Error(`Upload failed: ${up.error.message}`);
      setStep(t("Checking the receipt on the server..."));
      const fin = await fetch(`/api/orgs/${orgId}/expenses/${c.expenseId}/receipt`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ path: c.path }),
      });
      const done = (await fin.json()) as { error?: string };
      if (!fin.ok) throw new Error(t(done.error ?? "The receipt could not be verified"));
      toast.success(t("Request sent"));
      router.push(`/orgs/${orgId}/expenses/${c.expenseId}`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false); setStep("");
    }
  }

  return (
    <div className="card card-pad flex flex-col gap-4">
      <div><div className="label">{t("Step 1 · The request")}</div><h2 className="mt-1 text-2xl font-semibold tracking-tight">{t("New spending request")}</h2></div>
      <select className={field} value={fundId} onChange={(e) => setFundId(e.target.value)} aria-label={t("Fund")}>
        <option value="">{t("Fund...")}</option>
        {funds.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
      </select>
      <input className={field} placeholder={t("What is it for? (e.g. Venue for the community event)")} value={concept} onChange={(e) => setConcept(e.target.value)} aria-label={t("What is it for?")} />
      <label className="flex flex-col gap-1.5"><span className={label}>{t("Amount to pay")} ({assetCode} (devnet))</span>
        <input className={field} inputMode="decimal" placeholder="1000" value={amount} onChange={(e) => setAmount(e.target.value)} />
        {reqUnits !== null && <span className="hint tabular">{t("= {n} minimum units", { n: reqUnits.toString() })}</span>}
      </label>
      <input className={`${field} font-mono !text-xs`} placeholder={t("Wallet address to pay")} value={payout} onChange={(e) => setPayout(e.target.value)} aria-label={t("Wallet address to pay")} />

      <div className="mt-2 border-t border-stone pt-4"><div className="label">{t("Step 2 · The receipt")}</div><h3 className="mt-1 text-lg font-semibold tracking-tight">{t("JPG, PNG or PDF, max 5 MB")}</h3></div>
      <label className="file-drop"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white"><Shape width={24} fill="var(--color-ocean)" /></span>
        <input type="file" aria-label={t("Receipt file")} accept="image/jpeg,image/png,application/pdf" onChange={(e) => void pickFile(e.target.files?.[0] ?? null)} /></label>
      <p className="hint">{t("We try to read the receipt automatically. It is only a suggestion: type or correct the details exactly as the receipt says.")}</p>
      {ai.state !== "idle" && (
        <p role="status" className={`notice flex items-center gap-2 ${ai.state === "reading" ? "motion-safe:animate-pulse" : ""}`}>
          <Shape width={18} fill="var(--color-ocean)" className="shrink-0" /><span>{ai.note}{ai.suggested.length > 0 && ` ${t("Filled: {fields}.", { fields: ai.suggested.join(", ") })}`}</span>
        </p>
      )}
      <input className={field} placeholder={t("Provider (who issued it)")} value={provider} onChange={(e) => setProvider(e.target.value)} aria-label={t("Provider")} />
      <label className="flex flex-col gap-1.5"><span className={label}>{t("Amount on the receipt")}</span>
        <input className={field} inputMode="decimal" placeholder="1000" value={rAmount} onChange={(e) => setRAmount(e.target.value)} />
        {recUnits !== null && <span className="hint tabular">{t("= {n} minimum units", { n: recUnits.toString() })}</span>}
      </label>
      {differs && <p role="alert" className="notice notice-warn">{t("The receipt amount ({receipt}) is different from the amount requested ({requested}). Check both before sending.", { receipt: `${rAmount} ${currency}`, requested: `${amount} ${assetCode}` })}</p>}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[7rem_1fr_1fr]">
        <input className={field} placeholder={t("Currency")} value={currency} onChange={(e) => setCurrency(e.target.value)} aria-label={t("Currency")} />
        <input className={field} type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label={t("Receipt date")} />
        <select className={field} value={category} onChange={(e) => setCategory(e.target.value)} aria-label={t("Category")}>
          <option value="">{t("Category...")}</option>
          {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{t(c)}</option>)}
        </select>
      </div>
      {step && <p className="notice" role="status">{step}</p>}
      {error && <p role="alert" className="notice notice-danger break-words">{error}</p>}
      <button onClick={submit} disabled={!ready || busy} aria-busy={busy} className="btn btn-primary">
        {busy ? t("Working...") : created ? t("Retry upload") : t("Send request")}
      </button>
    </div>
  );
}
