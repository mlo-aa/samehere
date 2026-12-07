"use client";

import { useState } from "react";
import { emailSendError } from "@/lib/authForm";
import { clientBaseUrl } from "@/lib/appUrl";
import { createSupabaseBrowser } from "@/lib/supabase/client";
import { useToast } from "@/components/ui/Toaster";
import { useT } from "@/i18n/client";

/** Non-blocking reminder for an unconfirmed email. Nothing in the app depends on it; it only offers to resend the link. */
export default function ConfirmEmailNotice({ email }: { email: string }) {
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error" | "hidden">("idle");
  const [message, setMessage] = useState("");
  const toast = useToast();
  const t = useT();

  async function resend() {
    setState("sending");
    try {
      const { error } = await createSupabaseBrowser().auth.resend({
        type: "signup", email, options: { emailRedirectTo: `${clientBaseUrl()}/auth/callback` },
      });
      if (error) throw error;
      setState("sent");
      toast.success(t("Confirmation link sent"));
    } catch (e) {
      const err = e as { message?: string; code?: string };
      setState("error");
      setMessage(emailSendError(err.message ?? "", err.code, t));
    }
  }

  if (state === "hidden") return null;
  return (
    <div role="status" className="notice notice-warn mx-auto flex w-full max-w-5xl flex-wrap items-center gap-3">
      <span className="font-medium">{t("Confirm your email.")}</span>
      <span className="text-ink-500">
        {state === "sent" ? t("We sent a new link to {email}.", { email }) : state === "error" ? message : t("You can keep using the app meanwhile.")}
      </span>
      {state !== "sent" && (
        <button onClick={resend} disabled={state === "sending"} className="btn btn-outline btn-sm !py-1" aria-busy={state === "sending"}>
          {state === "sending" ? t("Sending...") : t("Resend")}
        </button>
      )}
      <button onClick={() => setState("hidden")} aria-label={t("Dismiss")} className="ml-auto text-ink-500">×</button>
    </div>
  );
}
