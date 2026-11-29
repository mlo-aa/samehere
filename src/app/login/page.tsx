"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { BRAND } from "@/config/brand";
import { AUTH_LINK_ERROR, friendlyAuthError, MIN_PASSWORD, safeNext, validateCredentials } from "@/lib/authForm";
import { createSupabaseBrowser } from "@/lib/supabase/client";
import { getSupabaseEnv } from "@/lib/supabase/env";

type Mode = "signin" | "signup";

export default function LoginPage() {
  return <Suspense fallback={null}><LoginForm /></Suspense>;
}

function LoginForm() {
  const [mode, setMode] = useState<Mode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [link, setLink] = useState<"closed" | "open" | "sent">("closed");
  const configured = getSupabaseEnv() !== null;
  const nextPath = () => safeNext(new URLSearchParams(window.location.search).get("next"), window.location.origin);
  // /auth/callback sends people back here with ?error=auth when the link is expired, used already or opened in another browser.
  const linkError = useSearchParams().get("error") === "auth" ? AUTH_LINK_ERROR : "";

  async function submitPassword(e: React.FormEvent) {
    e.preventDefault();
    setError(""); setNotice("");
    const invalid = validateCredentials(email, password);
    if (invalid) { setError(invalid); return; }
    setBusy(true);
    try {
      const auth = createSupabaseBrowser().auth;
      if (mode === "signup") {
        const { data, error: err } = await auth.signUp({ email: email.trim(), password, options: { emailRedirectTo: `${window.location.origin}/auth/callback` } });
        if (err) throw err;
        if (!data.session) { setNotice("Account created. Check your inbox to confirm your email, then sign in."); return; }
      } else {
        const { error: err } = await auth.signInWithPassword({ email: email.trim(), password });
        if (err) throw err;
      }
      await fetch("/api/auth/claim-invites", { method: "POST" }).catch(() => null); // pending invitations -> memberships (never blocks login)
      window.location.assign(nextPath()); // full load so the server sees the new session cookie
    } catch (err) {
      const a = err as { message?: string; code?: string };
      setError(friendlyAuthError(a.message ?? "", a.code));
    } finally {
      setBusy(false);
    }
  }

  async function sendLink(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) { setError("Enter a valid email address."); return; }
    setBusy(true);
    try {
      const { error: err } = await createSupabaseBrowser().auth.signInWithOtp({
        email: email.trim(),
        options: { emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(nextPath())}` },
      });
      if (err) throw err;
      setLink("sent");
    } catch (err) {
      const a = err as { message?: string; code?: string };
      setError(friendlyAuthError(a.message ?? "", a.code));
    } finally {
      setBusy(false);
    }
  }

  const input = "rounded-full border border-stone bg-off px-5 py-3";
  return (
    <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-4 p-6">
      <h1 className="text-4xl font-semibold tracking-tighter">{mode === "signin" ? `Sign in to ${BRAND.name}` : `Create your ${BRAND.name} account`}</h1>
      {!configured && <p className="rounded-2xl bg-lime-200 p-3 text-sm">Supabase is not configured in this environment.</p>}

      <form onSubmit={submitPassword} className="flex flex-col gap-3" noValidate>
        <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@community.org" className={input} aria-label="Email" />
        <input
          type="password" required minLength={MIN_PASSWORD} value={password} onChange={(e) => setPassword(e.target.value)}
          autoComplete={mode === "signin" ? "current-password" : "new-password"} placeholder={mode === "signup" ? `Password (min ${MIN_PASSWORD} characters)` : "Password"}
          className={input} aria-label="Password"
        />
        <button disabled={!configured || busy} className="rounded-full bg-lime px-5 py-3 font-medium text-ink disabled:opacity-40">
          {busy ? "Working..." : mode === "signin" ? "Sign in" : "Create account"}
        </button>
        {(error || linkError) && <p role="alert" className="text-sm text-danger">{error || linkError}</p>}
        {notice && <p role="status" className="rounded-2xl border border-stone bg-off p-3 text-sm">{notice}</p>}
      </form>
      <p className="text-sm text-ink-500">
        {mode === "signin" ? "New here? " : "Already have an account? "}
        <button type="button" className="font-medium text-ink underline" onClick={() => { setMode(mode === "signin" ? "signup" : "signin"); setError(""); setNotice(""); }}>
          {mode === "signin" ? "Create an account" : "Sign in"}
        </button>
      </p>

      <div className="border-t border-stone pt-4">
        {link === "sent" ? (
          <p className="rounded-3xl border border-stone bg-off p-4 text-sm">Check your inbox. The link signs you in on this device.</p>
        ) : link === "closed" ? (
          <button type="button" className="text-sm text-ink-500 underline" onClick={() => setLink("open")}>Prefer no password? Email me a sign-in link</button>
        ) : (
          <form onSubmit={sendLink} className="flex flex-col gap-2">
            <p className="text-sm text-ink-500">We email you a link to the address above. No password needed.</p>
            <button disabled={!configured || busy} className="rounded-full border border-ink/20 bg-off px-5 py-3 font-medium disabled:opacity-40">{busy ? "Sending..." : "Email me a link"}</button>
          </form>
        )}
      </div>
    </div>
  );
}
