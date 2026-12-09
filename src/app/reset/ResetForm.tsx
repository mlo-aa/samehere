"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useT } from "@/i18n/client";
import { appUrl, friendlyAuthError, MIN_PASSWORD, validateNewPassword } from "@/lib/authForm";
import { createSupabaseBrowser } from "@/lib/supabase/client";

// The page the "choose a new password" email lands on: /auth/callback has already turned the link into a session. Without one (an old
// link, another browser) there is nothing to change, and the person is sent to ask for a new link.
type Phase = "checking" | "form" | "no-session" | "done";

export default function ResetForm() {
  const t = useT();
  const [phase, setPhase] = useState<Phase>("checking");
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const { data } = await createSupabaseBrowser().auth.getSession();
        if (alive) setPhase(data.session ? "form" : "no-session");
      } catch { if (alive) setPhase("no-session"); }
    })();
    return () => { alive = false; };
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const invalid = validateNewPassword(password, again, t);
    if (invalid) { setError(invalid); return; }
    setBusy(true);
    try {
      const { error: err } = await createSupabaseBrowser().auth.updateUser({ password });
      if (err) { setError(friendlyAuthError(err.message, (err as { code?: string }).code, t)); return; }
      setPhase("done");
      window.setTimeout(() => window.location.assign(appUrl(window.location.origin)), 1500);
    } catch (e2) {
      setError(friendlyAuthError(e2 instanceof Error ? e2.message : "", undefined, t));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page page-narrow">
      <div className="card card-pad flex flex-col gap-4 shadow-[var(--shadow-lift)]">
        <div>
          <div className="label">{t("Forgot your password?")}</div>
          <h1 className="mt-2 text-[clamp(1.7rem,4.5vw,2.3rem)]">{t("Choose a new password")}</h1>
        </div>
        {phase === "checking" && <p role="status" className="hint">{t("One moment...")}</p>}
        {phase === "no-session" && (
          <div className="flex flex-col gap-3">
            <p role="alert" className="notice notice-warn">{t("The link expired or was opened in another browser. Request a new one.")}</p>
            <Link href="/login" className="btn btn-primary self-start">{t("Back to sign in")}</Link>
          </div>
        )}
        {phase === "form" && (
          <form onSubmit={submit} className="flex flex-col gap-3" noValidate>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="new-password" className="label">{t("New password")}</label>
              <input id="new-password" type="password" required minLength={MIN_PASSWORD} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder={t("At least {n} characters", { n: MIN_PASSWORD })} className="input" />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="new-password-again" className="label">{t("Repeat the new password")}</label>
              <input id="new-password-again" type="password" required autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} className="input" />
            </div>
            <button disabled={busy} aria-busy={busy} className="btn btn-primary">{busy ? t("Working...") : t("Save the new password")}</button>
            {error && <p role="alert" className="notice notice-danger">{error}</p>}
          </form>
        )}
        {phase === "done" && <p role="status" className="notice">{t("Your password was changed. Taking you to your dashboard...")}</p>}
      </div>
    </div>
  );
}
