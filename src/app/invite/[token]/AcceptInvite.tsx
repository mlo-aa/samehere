"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { MIN_PASSWORD } from "@/lib/authForm";
import { useT } from "@/i18n/client";

type Mode = "signup" | "signin";

/**
 * Accepting an invitation, all server-side: a signed-in person just confirms; otherwise they create an account (no email confirmation: the
 * invitation is the proof) or sign in, with email + password. Then they land inside the organization. Nothing is emailed.
 * `lockedEmail` is only known to the server (the page gets a masked one); when the invitation is for one address, the person types it themselves.
 */
export default function AcceptInvite({ input, maskedEmail, signedInAs }: { input: string; lockedEmail?: string | null; maskedEmail: string | null; signedInAs: string | null }) {
  const t = useT();
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("signup");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function accept(body: Record<string, unknown>) {
    setBusy(true); setError("");
    try {
      const res = await fetch("/api/invites/accept", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ input, ...body }) });
      const json = (await res.json().catch(() => ({}))) as { error?: string; orgId?: string; next?: string };
      if (!res.ok || !json.orgId) { setError(t(json.error ?? "Something went wrong. Try again in a moment.")); setBusy(false); return; }
      router.push(json.next ?? `/orgs/${json.orgId}`); router.refresh(); // the session cookie was set by the response; refresh makes the server read it
    } catch { setError(t("Something went wrong. Try again in a moment.")); setBusy(false); }
  }

  if (signedInAs) {
    return (
      <div className="flex flex-col gap-3">
        <p className="text-ink-500">{t("You are signed in as {email}.", { email: signedInAs })}</p>
        <button type="button" onClick={() => accept({ mode: "session" })} disabled={busy} aria-busy={busy} className="btn btn-primary">{busy ? t("Working...") : t("Join the organization")}</button>
        {error && <p role="alert" className="notice notice-danger">{error}</p>}
      </div>
    );
  }
  return (
    <form onSubmit={(e) => { e.preventDefault(); void accept({ mode, email, password }); }} className="flex flex-col gap-3">
      <div role="group" aria-label={t("Account")} className="flex gap-1 rounded-full bg-sky-100 p-1 text-sm self-start">
        {(["signup", "signin"] as const).map((m) => (
          <button key={m} type="button" aria-pressed={mode === m} onClick={() => { setMode(m); setError(""); }}
            className={`rounded-full px-4 py-2 ${mode === m ? "bg-ink text-white shadow" : "text-ink-500 hover:text-ink"}`}>{m === "signup" ? t("Create account") : t("Sign in")}</button>
        ))}
      </div>
      {maskedEmail && <p className="hint">{t("This invitation is for {email}. Use that address.", { email: maskedEmail })}</p>}
      <label className="flex flex-col gap-1 text-sm">{t("Email")}
        <input type="email" required autoComplete="email" className="input" value={email} onChange={(e) => setEmail(e.target.value)} />
      </label>
      <label className="flex flex-col gap-1 text-sm">{t("Password")}
        <input type="password" required minLength={MIN_PASSWORD} autoComplete={mode === "signin" ? "current-password" : "new-password"} className="input" value={password} onChange={(e) => setPassword(e.target.value)}
          placeholder={mode === "signup" ? t("At least {n} characters", { n: MIN_PASSWORD }) : t("Your password")} />
      </label>
      <button disabled={busy} aria-busy={busy} className="btn btn-primary">{busy ? t("Working...") : mode === "signup" ? t("Create account and join") : t("Sign in and join")}</button>
      {error && <p role="alert" className="notice notice-danger">{error}</p>}
    </form>
  );
}
