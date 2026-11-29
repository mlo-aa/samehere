"use client";

import { useState } from "react";
import { friendlyAuthError } from "@/lib/authForm";
import { createSupabaseBrowser } from "@/lib/supabase/client";
import { useToast } from "@/components/ui/Toaster";

/** Non-blocking reminder for an unconfirmed email. Nothing in the app depends on it; it only offers to resend the link. */
export default function ConfirmEmailNotice({ email }: { email: string }) {
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error" | "hidden">("idle");
  const [message, setMessage] = useState("");
  const toast = useToast();

  async function resend() {
    setState("sending");
    try {
      const { error } = await createSupabaseBrowser().auth.resend({
        type: "signup", email, options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
      });
      if (error) throw error;
      setState("sent");
      toast.success("Confirmation link sent");
    } catch (e) {
      const err = e as { message?: string; code?: string };
      setState("error");
      toast.error("We could not send the email right now.");
      setMessage(friendlyAuthError(err.message ?? "", err.code).replace("Something went wrong. Try again in a moment.", "We could not send the email right now. Try again in a few minutes."));
    }
  }

  if (state === "hidden") return null;
  return (
    <div role="status" className="notice notice-warn mx-auto flex w-full max-w-5xl flex-wrap items-center gap-3">
      <span className="font-medium">Confirm your email.</span>
      <span className="text-ink-500">
        {state === "sent" ? `We sent a new link to ${email}.` : state === "error" ? message : "You can keep using the app meanwhile."}
      </span>
      {state !== "sent" && (
        <button onClick={resend} disabled={state === "sending"} className="btn btn-outline btn-sm !py-1" aria-busy={state === "sending"}>
          {state === "sending" ? "Sending..." : "Resend"}
        </button>
      )}
      <button onClick={() => setState("hidden")} aria-label="Dismiss" className="ml-auto text-ink-500">×</button>
    </div>
  );
}
