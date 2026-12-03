"use client";

import { useState } from "react";
import OtpCodeForm, { type AuthFailure } from "@/components/OtpCodeForm";
import { claimUrl } from "@/lib/authForm";
import { useT } from "@/i18n/client";

/** The link holder asks for a code (and link) to be emailed to the invited mailbox and types the code here. The address stays masked: the server knows it. */
export default function AcceptInvite({ token, maskedEmail }: { token: string; maskedEmail: string }) {
  const t = useT();
  const [state, setState] = useState<"idle" | "busy" | "sent">("idle");
  const [error, setError] = useState("");

  async function send(): Promise<AuthFailure | null> {
    try {
      const res = await fetch("/api/invite-link/send", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token }) });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      return res.ok ? null : { message: t(body.error ?? "Something went wrong.") };
    } catch { return { message: t("Something went wrong. Try again in a moment.") }; }
  }
  async function first() {
    setState("busy"); setError("");
    const failure = await send();
    if (failure) { setError(failure.message ?? ""); setState("idle"); } else setState("sent");
  }
  async function verify(code: string): Promise<AuthFailure | null> {
    const res = await fetch("/api/invite-link/verify", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token, code }) });
    const body = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
    if (!res.ok) return { message: body.error ?? "", code: body.code };
    window.location.assign(claimUrl(window.location.origin, "/app")); // full load so the server sees the new session cookie
    return null;
  }

  if (state === "sent") {
    return <OtpCodeForm email={maskedEmail} onVerify={verify} onResend={send}
      intro={t("Check your inbox at {email}. Enter the 6-digit code, or open the link in the same email: either one signs you in and adds you to the organization.", { email: maskedEmail })} />;
  }
  return (
    <div className="flex flex-col gap-3">
      <p className="text-ink-500">{t("We will email a 6-digit code (and a link) to {email}. Either one joins you.", { email: maskedEmail })}</p>
      <button type="button" onClick={first} disabled={state === "busy"} aria-busy={state === "busy"} className="btn btn-primary">{state === "busy" ? t("Sending...") : t("Email me a code")}</button>
      {error && <p role="alert" className="notice notice-danger">{error}</p>}
    </div>
  );
}
