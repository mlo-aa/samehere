"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { parseInviteInput } from "@/domain/appInvite";
import { useT } from "@/i18n/client";

/** "Tengo un código": accepts the code or a pasted link, checks it with the server, then opens /invite/<token or code>. */
export default function CodeEntry() {
  const t = useT();
  const router = useRouter();
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function go(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const raw = value.trim().split("/invite/").pop() ?? ""; // a whole pasted link works too
    if (!parseInviteInput(raw)) { setError(t("That code does not look right. It has 8 letters and numbers.")); return; }
    setBusy(true);
    try {
      const res = await fetch("/api/invites/lookup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ input: raw }) });
      const json = (await res.json().catch(() => ({}))) as { error?: string; input?: string };
      if (!res.ok || !json.input) { setError(t(json.error ?? "Something went wrong. Try again in a moment.")); setBusy(false); return; }
      router.push(`/invite/${encodeURIComponent(json.input)}`);
    } catch { setError(t("Something went wrong. Try again in a moment.")); setBusy(false); }
  }
  return (
    <form onSubmit={go} className="flex flex-col gap-3">
      <label className="flex flex-col gap-1 text-sm">{t("Invitation code")}
        <input className="input font-mono uppercase tracking-widest" autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="ABCD-EFGH" value={value} onChange={(e) => setValue(e.target.value)} required />
      </label>
      <button disabled={busy || !value.trim()} aria-busy={busy} className="btn btn-primary">{busy ? t("Checking...") : t("Continue")}</button>
      {error && <p role="alert" className="notice notice-danger">{error}</p>}
    </form>
  );
}
