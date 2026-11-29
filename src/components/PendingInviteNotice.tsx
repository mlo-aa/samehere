"use client";

import { useState } from "react";
import { friendlyAuthError } from "@/lib/authForm";
import { createSupabaseBrowser } from "@/lib/supabase/client";

/** Shown when an invitation is waiting for this email but this session did not come from an email link. The button sends the link. */
export default function PendingInviteNotice({ email }: { email: string }) {
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [message, setMessage] = useState("");

  async function send() {
    setState("sending");
    try {
      const { error } = await createSupabaseBrowser().auth.signInWithOtp({
        email, options: { shouldCreateUser: false, emailRedirectTo: `${window.location.origin}/auth/callback` },
      });
      if (error) throw error;
      setState("sent");
    } catch (e) {
      const err = e as { message?: string; code?: string };
      setState("error");
      setMessage(friendlyAuthError(err.message ?? "", err.code).replace("Something went wrong. Try again in a moment.", "We could not send the email right now. Try again in a few minutes."));
    }
  }

  return (
    <div role="status" className="mx-auto flex w-full max-w-5xl flex-wrap items-center gap-3 rounded-2xl bg-lime-200 px-4 py-2 text-sm">
      <span className="font-medium">You have a pending invitation. Verify your email to accept.</span>
      {state === "sent" && <span className="text-ink-500">We sent a link to {email}. Open it in this browser.</span>}
      {state === "error" && <span className="text-ink-500">{message}</span>}
      {state !== "sent" && (
        <button onClick={send} disabled={state === "sending"} className="rounded-full border border-ink/20 bg-off px-3 py-1 font-medium disabled:opacity-40">
          {state === "sending" ? "Sending..." : "Send me a link"}
        </button>
      )}
    </div>
  );
}
