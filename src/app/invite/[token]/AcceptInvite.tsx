"use client";

import { useState } from "react";
import { useT } from "@/i18n/client";

/** The link holder asks for a sign-in link to the invited mailbox; opening that email is what joins them. */
export default function AcceptInvite({ token, maskedEmail }: { token: string; maskedEmail: string }) {
  const t = useT();
  const [state, setState] = useState<"idle" | "busy" | "sent">("idle");
  const [error, setError] = useState("");
  async function send() {
    setState("busy"); setError("");
    try {
      const res = await fetch("/api/invite-link/send", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token }) });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(t(body.error ?? "Something went wrong."));
      setState("sent");
    } catch (e) {
      setError((e as Error).message); setState("idle");
    }
  }
  if (state === "sent") return <p role="status" className="notice">{t("Check your inbox at {email}. The link signs you in and adds you to the organization.", { email: maskedEmail })}</p>;
  return (
    <div className="flex flex-col gap-3">
      <p className="text-ink-500">{t("We will email a sign-in link to {email}. Opening it joins you.", { email: maskedEmail })}</p>
      <button type="button" onClick={send} disabled={state === "busy"} aria-busy={state === "busy"} className="btn btn-primary">{state === "busy" ? t("Sending...") : t("Email me the link")}</button>
      {error && <p role="alert" className="notice notice-danger">{error}</p>}
    </div>
  );
}
