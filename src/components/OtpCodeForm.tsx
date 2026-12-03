"use client";

import { useEffect, useRef, useState } from "react";
import { cleanCode, otpVerifyError, OTP_LENGTH, RESEND_SECONDS, validateCode } from "@/lib/authForm";
import { useT } from "@/i18n/client";

export interface AuthFailure { message?: string; code?: string }

/**
 * The 6-digit code step shared by /login and /invite/<token>. It knows nothing about Supabase: the parent verifies the code and
 * resends it, and answers with the failure (or null). The address is shown locked: it is whoever the code was sent to.
 */
export default function OtpCodeForm({ email, onVerify, onResend, intro }: {
  email: string;
  onVerify: (code: string) => Promise<AuthFailure | null>;
  onResend: () => Promise<AuthFailure | null>;
  intro?: string;
}) {
  const t = useT();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  // The code was just sent: the resend cooldown runs until a fixed moment (a throttled background tab cannot stretch it).
  const [until, setUntil] = useState(() => Date.now() + RESEND_SECONDS * 1000);
  const [now, setNow] = useState(() => Date.now());
  const sentAt = useRef(0);
  useEffect(() => { sentAt.current = Date.now(); }, []);
  const left = Math.max(0, Math.ceil((until - now) / 1000));
  useEffect(() => {
    if (until <= Date.now()) return;
    const id = setInterval(() => { const n = Date.now(); setNow(n); if (n >= until) clearInterval(id); }, 1000);
    return () => clearInterval(id);
  }, [until]);

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    setError(""); setInfo("");
    const invalid = validateCode(code, t);
    if (invalid) { setError(invalid); return; }
    setBusy(true);
    try {
      const failure = await onVerify(code);
      if (failure) setError(otpVerifyError(failure.message ?? "", failure.code, Date.now() - sentAt.current, t));
    } finally { setBusy(false); }
  }

  async function resend() {
    if (left > 0 || busy) return;
    setError(""); setInfo(""); setBusy(true);
    try {
      const failure = await onResend();
      if (failure) { setError(failure.message ?? t("Something went wrong. Try again in a moment.")); return; }
      sentAt.current = Date.now(); setNow(Date.now()); setUntil(Date.now() + RESEND_SECONDS * 1000); setCode("");
      setInfo(t("A new code was sent. Check your inbox."));
    } finally { setBusy(false); }
  }

  return (
    <form onSubmit={verify} className="flex flex-col gap-3" noValidate>
      <p role="status" className="notice">{intro ?? t("Check your inbox. Enter the 6-digit code we sent, or open the link in the same email.")}</p>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="otp-email" className="label">{t("Email")}</label>
        <input id="otp-email" className="input" value={email} readOnly disabled autoComplete="off" />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="otp-code" className="label">{t("6-digit code")}</label>
        <input id="otp-code" className="input tabular text-center text-xl tracking-[0.4em]" value={code} onChange={(e) => setCode(cleanCode(e.target.value))}
          inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*" maxLength={OTP_LENGTH + 4} placeholder="••••••" autoFocus aria-describedby={error ? "otp-error" : undefined} />
      </div>
      <button disabled={busy || code.length !== OTP_LENGTH} aria-busy={busy} className="btn btn-primary">{busy ? t("Working...") : t("Verify code")}</button>
      <button type="button" onClick={resend} disabled={left > 0 || busy} className="btn btn-outline btn-sm">
        {left > 0 ? t("Resend code in {n}s", { n: left }) : t("Resend code")}
      </button>
      {error && <p id="otp-error" role="alert" className="notice notice-danger">{error}</p>}
      {info && <p role="status" className="notice">{info}</p>}
    </form>
  );
}
