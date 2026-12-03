"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import OrgAvatar from "@/components/OrgAvatar";
import { useToast } from "@/components/ui/Toaster";
import { DESCRIPTION_MAX, LOGO_MAX_BYTES, NAME_MAX } from "@/domain/orgProfile";
import { useT } from "@/i18n/client";

export interface ProfileInitial { name: string; description: string; logoUrl: string | null; links?: string[] }

/** Name, description and logo of the community, with a live preview. Admins only (the server and the database check it again). */
export default function ProfileForm({ orgId, initial }: { orgId: string; initial: ProfileInitial }) {
  const t = useT();
  const toast = useToast();
  const router = useRouter();
  const fileInput = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(initial.name);
  const [description, setDescription] = useState(initial.description);
  const [links, setLinks] = useState((initial.links ?? []).join("\n"));
  const [logoUrl, setLogoUrl] = useState<string | null>(initial.logoUrl);
  const [picked, setPicked] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // The preview of a chosen picture is a temporary local URL; it is released when the choice changes.
  useEffect(() => {
    if (!picked) { const reset = setTimeout(() => setPreview(null), 0); return () => clearTimeout(reset); }
    const url = URL.createObjectURL(picked);
    const show = setTimeout(() => setPreview(url), 0);
    return () => { clearTimeout(show); URL.revokeObjectURL(url); };
  }, [picked]);

  function choose(file: File | null) {
    setError("");
    if (file && file.size > LOGO_MAX_BYTES) { setError(t("The image is too big. The maximum is 1 MB.")); setPicked(null); if (fileInput.current) fileInput.current.value = ""; return; }
    setPicked(file);
  }

  const dirty = name.trim() !== initial.name || description.trim() !== initial.description.trim() || links.trim() !== (initial.links ?? []).join("\n").trim() || !!picked;
  const valid = name.trim().length > 0 && name.trim().length <= NAME_MAX && description.length <= DESCRIPTION_MAX;

  async function save() {
    if (!valid || busy) return;
    setBusy(true); setError("");
    try {
      const res = await fetch(`/api/orgs/${orgId}/profile`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, description, links: links.split("\n").filter((l) => l.trim()) }) });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(t(body.error ?? "Could not save the profile. Try again."));
      if (picked) {
        const form = new FormData(); form.set("file", picked);
        const up = await fetch(`/api/orgs/${orgId}/logo`, { method: "POST", body: form });
        const upBody = (await up.json().catch(() => ({}))) as { error?: string };
        if (!up.ok) throw new Error(t(upBody.error ?? "Could not save the logo. Try again."));
        setPicked(null); if (fileInput.current) fileInput.current.value = "";
      }
      toast.success(t("Saved"));
      router.refresh();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  async function removeLogo() {
    setBusy(true); setError("");
    try {
      const res = await fetch(`/api/orgs/${orgId}/logo`, { method: "DELETE" });
      if (!res.ok) throw new Error(t("Could not remove the logo. Try again."));
      setLogoUrl(null); setPicked(null);
      toast.success(t("Logo removed"));
      router.refresh();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  const shownLogo = preview ?? logoUrl;
  return (
    <div className="card card-pad flex flex-col gap-5">
      <div className="flex items-center gap-4" data-testid="preview">
        <OrgAvatar name={name || initial.name} src={shownLogo} size="lg" />
        <div className="min-w-0">
          <div className="truncate text-lg font-semibold tracking-tight">{name.trim() || initial.name}</div>
          {description.trim() && <p className="hint line-clamp-2">{description.trim()}</p>}
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <span className="label">{t("Logo")}</span>
        <div className="flex flex-wrap items-center gap-2">
          <label className="btn btn-outline btn-sm cursor-pointer">
            {t("Choose image")}
            <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" aria-label={t("Choose image")} onChange={(e) => choose(e.target.files?.[0] ?? null)} />
          </label>
          {(logoUrl || picked) && <button type="button" className="btn btn-outline btn-sm" disabled={busy} onClick={() => (picked ? choose(null) : removeLogo())}>{picked ? t("Discard") : t("Remove logo")}</button>}
        </div>
        <p className="hint !text-sm">{t("PNG, JPG or WebP, up to 1 MB. We crop it to a square.")}</p>
      </div>

      <label className="flex flex-col gap-1">
        <span className="label">{t("Community name")}</span>
        <input className="input" value={name} maxLength={NAME_MAX} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="flex flex-col gap-1">
        <span className="label">{t("Description")} <span className="chip">{t("Optional")}</span></span>
        <textarea className="input min-h-24 !rounded-2xl" value={description} maxLength={DESCRIPTION_MAX} rows={3} onChange={(e) => setDescription(e.target.value)} placeholder={t("What is this community for?")} />
        <span className="hint !text-sm tabular" aria-live="polite">{description.length}/{DESCRIPTION_MAX}</span>
      </label>

      <label className="flex flex-col gap-1">
        <span className="label">{t("Links")} <span className="chip">{t("Optional")}</span></span>
        <textarea className="input min-h-20 !rounded-2xl" value={links} rows={3} onChange={(e) => setLinks(e.target.value)} placeholder={"https://example.org\ninstagram.com/yourcommunity"} inputMode="url" autoCapitalize="none" spellCheck={false} />
        <span className="hint !text-sm">{t("Website and social networks, one per line (up to 5). They appear on your public profile.")}</span>
      </label>

      {error && <p role="alert" className="notice notice-danger break-words">{error}</p>}
      <button type="button" className="btn btn-primary" disabled={!dirty || !valid || busy} aria-busy={busy} onClick={save}>{busy ? t("Working...") : t("Save")}</button>
    </div>
  );
}
