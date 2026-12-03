"use client";

import Image from "next/image";
import { Suspense, useState } from "react";
import { useToast } from "@/components/ui/Toaster";
import { useT } from "@/i18n/client";
import { Shape } from "@/components/BrandShapes";
import { PasskeyLoginButton } from "@/components/PasskeyButtons";
import { useSearchParams } from "next/navigation";
import { BRAND } from "@/config/brand";
import OtpCodeForm, { type AuthFailure } from "@/components/OtpCodeForm";
import { authLinkError, claimUrl, friendlyAuthError, MIN_PASSWORD, otpSendError, safeNext, validateCredentials } from "@/lib/authForm";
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
  const [showPw, setShowPw] = useState(false);
  const toast = useToast();
  const t = useT();
  const nextPath = () => safeNext(new URLSearchParams(window.location.search).get("next") ?? "/app", window.location.origin);
  // /auth/callback sends people back here with ?error=auth when the link is expired, used already or opened in another browser.
  const linkError = useSearchParams().get("error") === "auth" ? authLinkError(t) : "";

  async function submitPassword(e: React.FormEvent) {
    e.preventDefault();
    setError(""); setNotice("");
    const invalid = validateCredentials(email, password, t);
    if (invalid) { setError(invalid); return; }
    setBusy(true);
    try {
      const auth = createSupabaseBrowser().auth;
      if (mode === "signup") {
        const { data, error: err } = await auth.signUp({ email: email.trim(), password, options: { emailRedirectTo: `${window.location.origin}/auth/callback` } });
        if (err) throw err;
        if (!data.session) { setNotice(t("Account created. Check your inbox to confirm your email, then sign in.")); return; }
      } else {
        const { error: err } = await auth.signInWithPassword({ email: email.trim(), password });
        if (err) throw err;
      }
      window.location.assign(nextPath()); // full load so the server sees the new session cookie
    } catch (err) {
      const a = err as { message?: string; code?: string };
      setError(friendlyAuthError(a.message ?? "", a.code, t));
    } finally {
      setBusy(false);
    }
  }

  /** Emails a 6-digit code (and, in the same email, the sign-in link). Only for people who already have an account. */
  async function requestCode(): Promise<AuthFailure | null> {
    const { error: err } = await createSupabaseBrowser().auth.signInWithOtp({
      email: email.trim(),
      options: { shouldCreateUser: false, emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(nextPath())}` },
    });
    return err ? { message: err.message, code: (err as { code?: string }).code } : null;
  }

  async function sendCode(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) { setError(t("Enter a valid email address.")); return; }
    setBusy(true);
    try {
      const failure = await requestCode();
      if (failure) { setError(otpSendError(failure.message ?? "", failure.code, t)); return; }
      setLink("sent");
      toast.success(t("Code sent. Check your inbox."));
    } finally {
      setBusy(false);
    }
  }

  async function verifyCode(token: string): Promise<AuthFailure | null> {
    const { error: err } = await createSupabaseBrowser().auth.verifyOtp({ email: email.trim(), token, type: "email" });
    if (err) return { message: err.message, code: (err as { code?: string }).code };
    // The session cookie exists now. /auth/claim claims any invitation for this mailbox (what the email link does), then goes on.
    window.location.assign(claimUrl(window.location.origin, nextPath()));
    return null;
  }

  async function resendCode(): Promise<AuthFailure | null> {
    const failure = await requestCode();
    return failure ? { message: otpSendError(failure.message ?? "", failure.code, t) } : null;
  }

  return (
    <div className="mx-auto grid w-full max-w-5xl flex-1 gap-8 px-5 py-8 sm:px-6 lg:grid-cols-[1fr_1.05fr] lg:items-stretch lg:py-12">
      <div className="flex flex-col justify-center gap-5">
        <div className="card card-pad flex flex-col gap-5 shadow-[var(--shadow-lift)]">
          <div>
            <div className="label">{mode === "signin" ? t("Welcome back") : t("Get started")}</div>
            <h1 className="mt-2 text-[clamp(1.9rem,5vw,2.5rem)]">{mode === "signin" ? t("Sign in to {name}", { name: BRAND.name }) : t("Create your {name} account", { name: BRAND.name })}</h1>
          </div>
          {!configured && <p className="notice notice-warn">{t("Supabase is not configured in this environment.")}</p>}

          <div role="group" aria-label={t("Sign in or create an account")} className="grid grid-cols-2 gap-1 rounded-full border border-stone bg-off p-1 text-sm font-medium">
            {(["signin", "signup"] as const).map((m) => (
              <button key={m} type="button" aria-pressed={mode === m} onClick={() => { setMode(m); setError(""); setNotice(""); }}
                className={`rounded-full px-4 py-2 transition-all duration-200 ${mode === m ? "bg-ink text-white shadow" : "text-ink-500 hover:text-ink"}`}>
                {m === "signin" ? t("Sign in") : t("Create account")}
              </button>
            ))}
          </div>

          <form onSubmit={submitPassword} className="flex flex-col gap-3" noValidate>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="login-email" className="label">{t("Email")}</label>
              <input id="login-email" type="email" required autoComplete="email" value={email} readOnly={link === "sent"} onChange={(e) => setEmail(e.target.value)} placeholder={t("you@community.org")} className="input" />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="login-password" className="label">{t("Password")}</label>
              <div className="relative">
                <input
                  id="login-password" type={showPw ? "text" : "password"} required minLength={MIN_PASSWORD} value={password} onChange={(e) => setPassword(e.target.value)}
                  autoComplete={mode === "signin" ? "current-password" : "new-password"} placeholder={mode === "signup" ? t("At least {n} characters", { n: MIN_PASSWORD }) : t("Your password")} className="input pr-20"
                />
                {/* Outside the <label>, with a fixed accessible name; the state is announced through aria-pressed. */}
                <button type="button" onClick={() => setShowPw((v) => !v)} aria-label={t("Show password")} aria-pressed={showPw}
                  className={`absolute right-2 top-1/2 -translate-y-1/2 rounded-full px-3 py-1 text-xs font-medium transition-colors ${showPw ? "bg-ink text-white" : "text-ink-500 hover:text-ink"}`}>{t("Show")}</button>
              </div>
            </div>
            <button disabled={!configured || busy} aria-busy={busy} className="btn btn-primary mt-1">
              {busy ? t("Working...") : mode === "signin" ? t("Sign in") : t("Create account")}
            </button>
            {(error || linkError) && <p role="alert" className="notice notice-danger">{error || linkError}</p>}
            {notice && <p role="status" className="notice">{notice}</p>}
          </form>

          <PasskeyLoginButton />

          <div className="border-t border-stone pt-4">
            {link === "sent" ? (
              <div className="flex flex-col gap-2">
                <OtpCodeForm email={email.trim()} onVerify={verifyCode} onResend={resendCode} />
                <button type="button" className="link self-start text-sm" onClick={() => setLink("open")}>{t("Use another email")}</button>
              </div>
            ) : link === "closed" ? (
              <button type="button" className="link text-sm" onClick={() => setLink("open")}>{t("Prefer no password? Email me a code")}</button>
            ) : (
              <form onSubmit={sendCode} className="flex flex-col gap-2">
                <p className="hint">{t("We email a 6-digit code to the address above (and a link, if you prefer it). No password needed.")}</p>
                <button disabled={!configured || busy} aria-busy={busy} className="btn btn-outline">{busy ? t("Sending...") : t("Get a code")}</button>
              </form>
            )}
          </div>
        </div>
      </div>

      <aside aria-hidden="true" className="relative isolate hidden min-h-[30rem] overflow-hidden rounded-[2rem] bg-ocean-900 text-white lg:block">
        <Image src="/images/sky-3.jpg" alt="" fill sizes="(min-width: 1024px) 560px, 0px" quality={70} className="-z-20 object-cover object-[50%_30%]" />
        {/* Overlay keeps the white headline above AA contrast whatever part of the photo sits under it. */}
        <div className="absolute inset-0 -z-10 bg-gradient-to-b from-ocean-900/80 via-ocean-900/45 to-ocean-900/80" />
        <div className="relative flex h-full flex-col justify-between p-8">
          <p className="text-[clamp(1.8rem,3vw,2.6rem)] font-semibold leading-[1.05] tracking-[-0.04em] [font-family:var(--font-inter-tight)]">{t("Shared money.")}<br />{t("Shared decisions.")}</p>
          <div className="flex flex-col gap-3">
            <div className="glass-card glass-aurora tex p-4 text-ink">
              <div className="label">{t("Proposal · 2 of 3")}</div>
              <div className="my-3 flex gap-1.5"><Shape width={34} fill="var(--color-ink)" /><Shape width={34} fill="var(--color-ink)" /><Shape width={34} stroke="var(--color-ink)" /></div>
              <div className="text-sm text-ink-500">{t("Two admins approve. The payment is checked on-chain.")}</div>
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
}
