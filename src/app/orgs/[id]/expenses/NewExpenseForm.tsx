"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { EXPENSE_CATEGORIES } from "@/domain/categories";
import { formatUnits, parseDecimalToUnits } from "@/domain/money";
import { validateReceiptMeta } from "@/domain/receiptFile";
import { validateExpenseForm, type FieldError } from "@/domain/expenseForm";
import { convertUnits, isAssetCurrency } from "@/domain/fx";
import { isValidPayoutAddress, type PayoutChain, type PayoutStatus } from "@/chain/payoutAddress";
import { createSupabaseBrowser } from "@/lib/supabase/client";
import { useToast } from "@/components/ui/Toaster";
import { useT } from "@/i18n/client";
import { Shape } from "@/components/BrandShapes";

type Fund = { id: string; name: string };
const field = "input input-sm";
const label = "label";

type Quote = { rate: string; source: string; date: string };

export default function NewExpenseForm({ orgId, funds, decimals, assetCode, chain }: { orgId: string; funds: Fund[]; decimals: number; assetCode: string; chain: PayoutChain }) {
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
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [payoutOk, setPayoutOk] = useState<boolean | null>(null); // null = not checked yet
  const [payoutStatus, setPayoutStatus] = useState<PayoutStatus>("ok");
  const [quote, setQuote] = useState<Quote | null>(null);
  const [fxState, setFxState] = useState<"idle" | "loading" | "failed">("idle");
  const [rate, setRate] = useState("");
  const [created, setCreated] = useState<{ expenseId: string; path: string } | null>(null);

  const units = (v: string) => { try { return v.trim() ? parseDecimalToUnits(v, decimals) : null; } catch { return null; } };
  const reqUnits = units(amount), recUnits = units(rAmount);
  const touch = (k: string) => setTouched((p) => (p[k] ? p : { ...p, [k]: true }));
  const errors = validateExpenseForm({ concept, amount, rAmount, provider, currency, date, fundId, category }, decimals);
  const shown = (k: keyof typeof errors): FieldError | null => (touched[k] ? errors[k] ?? null : null);
  const networkName = chain === "stellar" ? "Stellar" : "Solana";
  const payoutError = touched.payout && payout.trim() && payoutOk === false;
  const sameAsset = isAssetCurrency(currency, assetCode);
  const converted = !sameAsset && recUnits !== null ? convertUnits(recUnits, rate) : null;
  // The difference warning compares in the asset: the receipt amount as is when it already is USDC/USD, or converted with the rate on screen.
  const comparable = sameAsset ? recUnits : converted;
  const differs = reqUnits !== null && comparable !== null && reqUnits !== comparable;
  const ready = Object.keys(errors).length === 0 && !!file && payoutOk === true && payout.trim().length > 0;

  // The address is checked for THIS organization's network as it is typed; the network lookup (account, trustline) only ever warns.
  useEffect(() => {
    const a = payout.trim();
    if (!a) { const z = setTimeout(() => { setPayoutOk(null); setPayoutStatus("ok"); }, 0); return () => clearTimeout(z); }
    let live = true;
    const timer = setTimeout(async () => {
      const valid = await isValidPayoutAddress(chain, a);
      if (!live) return;
      setPayoutOk(valid); setPayoutStatus("ok");
      if (!valid || chain !== "stellar") return;
      try {
        const res = await fetch(`/api/orgs/${orgId}/payout-check?address=${encodeURIComponent(a)}`, { signal: AbortSignal.timeout(10_000) });
        const body = (await res.json()) as { valid?: boolean; status?: PayoutStatus };
        if (live && res.ok && body.status) setPayoutStatus(body.status);
      } catch { /* no lookup: no warning, never an error */ }
    }, 350);
    return () => { live = false; clearTimeout(timer); };
  }, [payout, chain, orgId]);

  // Receipt in another currency: fetch a public rate (cached on the server). It can be edited, and a failure never blocks the form.
  useEffect(() => {
    const c = currency.trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(c) || isAssetCurrency(c, assetCode)) { const z = setTimeout(() => { setQuote(null); setFxState("idle"); setRate(""); }, 0); return () => clearTimeout(z); }
    let live = true;
    const timer = setTimeout(async () => {
      setFxState("loading");
      try {
        const res = await fetch(`/api/fx?from=${c}`, { signal: AbortSignal.timeout(10_000) });
        const body = (await res.json()) as { rate?: string; source?: string; date?: string };
        if (!live) return;
        if (!res.ok || !body.rate || !body.source || !body.date) throw new Error("no rate");
        setQuote({ rate: body.rate, source: body.source, date: body.date }); setRate(body.rate); setFxState("idle");
      } catch { if (live) { setQuote(null); setRate(""); setFxState("failed"); } }
    }, 450);
    return () => { live = false; clearTimeout(timer); };
  }, [currency, assetCode]);
  const rateEdited = !!quote && rate.trim() !== quote.rate;
  const fxBody = useMemo(() => (!sameAsset && converted !== null ? { rate: rate.trim().replace(",", "."), source: rateEdited || !quote ? "manual" : quote.source, date: quote?.date ?? new Date().toISOString().slice(0, 10) } : undefined), [sameAsset, converted, rate, rateEdited, quote]);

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
            fundId, concept, amountUnits: reqUnits.toString(), payoutAddress: payout.trim(), ...(fxBody ? { fx: fxBody } : {}),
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
      <Field error={shown("fundId")} t={t}>
        <select className={field} value={fundId} onChange={(e) => { setFundId(e.target.value); touch("fundId"); }} onBlur={() => touch("fundId")} aria-label={t("Fund")} aria-invalid={!!shown("fundId")}>
          <option value="">{t("Fund...")}</option>
          {funds.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
        </select>
      </Field>
      <Field error={shown("concept")} t={t}>
        <input className={field} placeholder={t("What is it for? (e.g. Venue for the community event)")} value={concept} onChange={(e) => { setConcept(e.target.value); touch("concept"); }} onBlur={() => touch("concept")} aria-label={t("What is it for?")} aria-invalid={!!shown("concept")} />
      </Field>
      <Field label={`${t("Amount to pay")} (${assetCode})`} error={shown("amount")} t={t}>
        <input className={field} inputMode="decimal" placeholder="1000" value={amount} onChange={(e) => { setAmount(e.target.value); touch("amount"); }} onBlur={() => touch("amount")} aria-invalid={!!shown("amount")} />
      </Field>
      <div className="flex flex-col gap-1.5">
        <input className={`${field} font-mono !text-xs`} placeholder={chain === "stellar" ? "G…" : t("Wallet address to pay")} value={payout} onChange={(e) => { setPayout(e.target.value); touch("payout"); }} onBlur={() => touch("payout")} aria-label={t("Wallet address to pay")} aria-invalid={!!payoutError} spellCheck={false} autoCapitalize="off" autoCorrect="off" />
        {touched.payout && !payout.trim() && <p role="alert" className="hint !text-danger">{t("Enter the wallet address to pay")}</p>}
        {payoutError && <p role="alert" className="hint !text-danger">{chain === "stellar" ? t("That is not a valid Stellar address. It starts with G (or C for a contract).") : t("That is not a valid Solana address (base58, 32 to 44 characters).")}</p>}
        {payoutOk === true && payoutStatus === "no_account" && <p role="status" className="notice notice-warn">{t("This {network} account does not exist on the network yet. It has to be created before it can receive {asset}. You can still send the request.", { network: networkName, asset: assetCode })}</p>}
        {payoutOk === true && payoutStatus === "no_trustline" && <p role="status" className="notice notice-warn">{t("This account has no {asset} trustline yet, so the payment would fail until its owner adds one. You can still send the request.", { asset: assetCode })}</p>}
      </div>

      <div className="mt-2 border-t border-stone pt-4"><div className="label">{t("Step 2 · The receipt")}</div><h3 className="mt-1 text-lg font-semibold tracking-tight">{t("JPG, PNG or PDF, max 5 MB")}</h3></div>
      <label className="file-drop"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white"><Shape width={24} fill="var(--color-ocean)" /></span>
        <input type="file" aria-label={t("Receipt file")} accept="image/jpeg,image/png,application/pdf" onChange={(e) => void pickFile(e.target.files?.[0] ?? null)} /></label>
      <p className="hint">{t("We try to read the receipt automatically. It is only a suggestion: type or correct the details exactly as the receipt says.")}</p>
      {ai.state !== "idle" && (
        <p role="status" className={`notice flex items-center gap-2 ${ai.state === "reading" ? "motion-safe:animate-pulse" : ""}`}>
          <Shape width={18} fill="var(--color-ocean)" className="shrink-0" /><span>{ai.note}{ai.suggested.length > 0 && ` ${t("Filled: {fields}.", { fields: ai.suggested.join(", ") })}`}</span>
        </p>
      )}
      <Field error={shown("provider")} t={t}>
        <input className={field} placeholder={t("Provider (who issued it)")} value={provider} onChange={(e) => { setProvider(e.target.value); touch("provider"); }} onBlur={() => touch("provider")} aria-label={t("Provider")} aria-invalid={!!shown("provider")} />
      </Field>
      <Field label={t("Amount on the receipt")} error={shown("rAmount")} t={t}>
        <input className={field} inputMode="decimal" placeholder="1000" value={rAmount} onChange={(e) => { setRAmount(e.target.value); touch("rAmount"); }} onBlur={() => touch("rAmount")} aria-invalid={!!shown("rAmount")} />
      </Field>
      {!sameAsset && /^[A-Za-z]{3}$/.test(currency.trim()) && (
        <div className="notice flex flex-col gap-2" aria-live="polite">
          {fxState === "loading" && <span>{t("Looking up the exchange rate...")}</span>}
          {fxState === "failed" && <span>{t("No exchange rate available right now. Type the amount to pay by hand, or enter a rate here.")}</span>}
          <label className="flex flex-wrap items-center gap-2 text-sm">
            <span>1 {currency.trim().toUpperCase()} =</span>
            <input className={`${field} !w-36 tabular`} inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} aria-label={t("Exchange rate in {asset} per {currency}", { asset: assetCode, currency: currency.trim().toUpperCase() })} />
            <span>{assetCode}</span>
          </label>
          {quote && <span className="hint">{rateEdited ? t("Rate edited by you. Source: {source}, {date}.", { source: quote.source, date: quote.date }) : t("Source: {source}, {date}.", { source: quote.source, date: quote.date })}</span>}
          {converted !== null && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="tabular font-medium">≈ {formatUnits(converted, decimals)} {assetCode}</span>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => { setAmount(formatUnits(converted, decimals)); touch("amount"); }}>{t("Use this amount")}</button>
            </div>
          )}
        </div>
      )}
      {differs && <p role="alert" className="notice notice-warn">{t("The receipt amount ({receipt}) is different from the amount requested ({requested}). Check both before sending.", { receipt: sameAsset ? `${rAmount} ${currency}` : `${formatUnits(comparable ?? 0n, decimals)} ${assetCode}`, requested: `${amount} ${assetCode}` })}</p>}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[7rem_1fr_1fr]">
        <Field error={shown("currency")} t={t}><input className={field} placeholder={t("Currency")} value={currency} onChange={(e) => { setCurrency(e.target.value); touch("currency"); }} onBlur={() => touch("currency")} aria-label={t("Currency")} aria-invalid={!!shown("currency")} /></Field>
        <Field error={shown("date")} t={t}><input className={field} type="date" value={date} onChange={(e) => { setDate(e.target.value); touch("date"); }} onBlur={() => touch("date")} aria-label={t("Receipt date")} aria-invalid={!!shown("date")} /></Field>
        <Field error={shown("category")} t={t}>
          <select className={field} value={category} onChange={(e) => { setCategory(e.target.value); touch("category"); }} onBlur={() => touch("category")} aria-label={t("Category")} aria-invalid={!!shown("category")}>
            <option value="">{t("Category...")}</option>
            {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{t(c)}</option>)}
          </select>
        </Field>
      </div>
      {step && <p className="notice" role="status">{step}</p>}
      {error && <p role="alert" className="notice notice-danger break-words">{error}</p>}
      <button onClick={submit} disabled={!ready || busy} aria-busy={busy} className="btn btn-primary">
        {busy ? t("Working...") : created ? t("Retry upload") : t("Send request")}
      </button>
    </div>
  );
}

/** A form row: optional label, the control, and its message as soon as the field has been touched. */
function Field({ label: text, error, children, t }: { label?: string; error: FieldError | null; children: React.ReactNode; t: (k: string, v?: Record<string, string | number>) => string }) {
  return (
    <label className="flex flex-col gap-1.5">
      {text && <span className={label}>{text}</span>}
      {children}
      {error && <span role="alert" className="hint !text-danger">{t(error.msg, error.vars)}</span>}
    </label>
  );
}
