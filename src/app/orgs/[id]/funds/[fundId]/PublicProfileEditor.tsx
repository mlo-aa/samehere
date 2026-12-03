"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "@/components/ui/Toaster";
import { CAPTION_MAX, METRICS_MAX, METRIC_LABEL_MAX, METRIC_VALUE_MAX, PHOTOS_MAX, PHOTO_MAX_BYTES } from "@/domain/publicProfile";
import { useT } from "@/i18n/client";

export interface EditorPhoto { id: string; url: string; caption: string | null }
export interface EditorProps {
  orgId: string; fundId: string; isPublic: boolean; budget: string; assetCode: string;
  photos: EditorPhoto[]; metrics: { value: string; label: string }[];
}

/** Admin tools of one fund's public page: visibility, assigned amount, photos (with captions) and impact metrics. */
export default function PublicProfileEditor(p: EditorProps) {
  const t = useT();
  const toast = useToast();
  const router = useRouter();
  const api = `/api/orgs/${p.orgId}/funds/${p.fundId}`;
  const fileInput = useRef<HTMLInputElement>(null);
  const [isPublic, setIsPublic] = useState(p.isPublic);
  const [budget, setBudget] = useState(p.budget);
  const [metrics, setMetrics] = useState(p.metrics);
  const [caption, setCaption] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function run(fn: () => Promise<Response>, ok: string, fallback: string) {
    setBusy(true); setError("");
    try {
      const res = await fn();
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(t(body.error ?? fallback));
      toast.success(ok);
      router.refresh();
      return true;
    } catch (e) { setError((e as Error).message); return false; } finally { setBusy(false); }
  }
  const patch = (body: unknown) => fetch(`${api}/public`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

  async function upload(file: File | null) {
    if (!file) return;
    if (file.size > PHOTO_MAX_BYTES) { setError(t("The photo is too big. The maximum is 5 MB.")); if (fileInput.current) fileInput.current.value = ""; return; }
    const form = new FormData(); form.set("file", file); form.set("caption", caption);
    const ok = await run(() => fetch(`${api}/photos`, { method: "POST", body: form }), t("Photo added"), "Could not save the photo. Try again.");
    if (ok) { setCaption(""); if (fileInput.current) fileInput.current.value = ""; }
  }

  const setMetric = (i: number, key: "value" | "label", v: string) => setMetrics((m) => m.map((x, j) => (j === i ? { ...x, [key]: v } : x)));

  return (
    <section className="card card-pad flex flex-col gap-6" aria-labelledby="pub-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="pub-title" className="text-xl font-semibold tracking-tight">{t("Public page of this fund")}</h2>
          <p className="hint mt-1">{t("It appears on your public profile only while this is on and the profile itself is on (Community settings).")}</p>
        </div>
        <button type="button" role="switch" aria-checked={isPublic} aria-label={t("Public page of this fund")} disabled={busy} className={`btn btn-sm ${isPublic ? "btn-primary" : "btn-outline"}`}
          onClick={async () => { if (await run(() => patch({ publicProfile: !isPublic }), isPublic ? t("Fund is private") : t("Fund is public"), "Could not save the public profile. Try again.")) setIsPublic(!isPublic); }}>
          {isPublic ? t("Public") : t("Private")}
        </button>
      </div>

      <div className="flex flex-col gap-2">
        <label className="label" htmlFor="budget">{t("Assigned amount")} ({p.assetCode}) <span className="chip">{t("Optional")}</span></label>
        <div className="flex flex-wrap gap-2">
          <input id="budget" className="input max-w-48" inputMode="decimal" value={budget} onChange={(e) => setBudget(e.target.value)} placeholder="1500" />
          <button type="button" className="btn btn-outline btn-sm" disabled={busy || budget === p.budget} onClick={() => run(() => patch({ budget }), t("Saved"), "Could not save the public profile. Try again.")}>{t("Save")}</button>
        </div>
      </div>

      <div className="flex flex-col gap-3">
        <h3 className="label">{t("Impact photos")} ({p.photos.length}/{PHOTOS_MAX})</h3>
        <p className="hint !text-sm">{t("JPG, PNG or WebP, up to 5 MB. We shrink them and remove location and camera data.")}</p>
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {p.photos.map((ph) => (
            <li key={ph.id} className="flex min-w-0 flex-col gap-1">
              {/* eslint-disable-next-line @next/next/no-img-element -- a public file already resized by the server */}
              <img src={ph.url} alt={ph.caption ?? ""} loading="lazy" className="aspect-square w-full rounded-2xl object-cover" />
              {ph.caption && <span className="hint line-clamp-2 !text-xs">{ph.caption}</span>}
              <button type="button" className="btn btn-outline btn-sm" disabled={busy} onClick={() => run(() => fetch(`${api}/photos?photo=${ph.id}`, { method: "DELETE" }), t("Photo removed"), "Could not remove the photo. Try again.")}>{t("Remove")}</button>
            </li>
          ))}
        </ul>
        {p.photos.length < PHOTOS_MAX && (
          <div className="flex flex-col gap-2">
            <input className="input" value={caption} maxLength={CAPTION_MAX} onChange={(e) => setCaption(e.target.value)} placeholder={t("Caption (optional)")} aria-label={t("Caption (optional)")} />
            <label className="btn btn-outline btn-sm w-fit cursor-pointer">
              {busy ? t("Working...") : t("Add photo")}
              <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" aria-label={t("Add photo")} disabled={busy} onChange={(e) => upload(e.target.files?.[0] ?? null)} />
            </label>
          </div>
        )}
      </div>

      <div className="flex flex-col gap-3">
        <h3 className="label">{t("Impact metrics")}</h3>
        <p className="hint !text-sm">{t("Numbers you report yourselves, like “120 · people came”. They are shown as reported by the community, not verified.")}</p>
        {metrics.map((m, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2">
            <input className="input w-28" value={m.value} maxLength={METRIC_VALUE_MAX} onChange={(e) => setMetric(i, "value", e.target.value)} placeholder="120" aria-label={t("Value")} />
            <input className="input min-w-0 flex-1" value={m.label} maxLength={METRIC_LABEL_MAX} onChange={(e) => setMetric(i, "label", e.target.value)} placeholder={t("people came")} aria-label={t("Label")} />
            <button type="button" className="btn btn-outline btn-sm" onClick={() => setMetrics((all) => all.filter((_, j) => j !== i))} aria-label={t("Remove metric")}>✕</button>
          </div>
        ))}
        <div className="flex flex-wrap gap-2">
          {metrics.length < METRICS_MAX && <button type="button" className="btn btn-outline btn-sm" onClick={() => setMetrics((all) => [...all, { value: "", label: "" }])}>{t("Add metric")}</button>}
          <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => run(() => fetch(`${api}/metrics`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ metrics }) }), t("Saved"), "Could not save the metrics. Try again.")}>{t("Save metrics")}</button>
        </div>
      </div>
      {error && <p role="alert" className="notice notice-danger break-words">{error}</p>}
    </section>
  );
}
