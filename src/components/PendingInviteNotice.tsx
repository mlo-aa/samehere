"use client";

import { useState } from "react";
import { friendlyAuthError } from "@/lib/authForm";
import { createSupabaseBrowser } from "@/lib/supabase/client";
import { useToast } from "@/components/ui/Toaster";

/** Shown when an invitation is waiting for this email but this session did not come from an email link. The button sends the link. */
export default function PendingInviteNotice({ email }: { email: string }) {
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [message, setMessage] = useState("");
  const toast = useToast();

  async function send() {
    setState("sending");
    try {
      const { error } = await createSupabaseBrowser().auth.signInWithOtp({
        email, options: { shouldCreateUser: false, emailRedirectTo: `${window.location.origin}/auth/callback` },
      });
      if (error) throw error;
      setState("sent");
      toast.success("Sign-in link sent");
    } catch (e) {
      const err = e as { message?: string; code?: string };
      setState("error");
      toast.error("We could not send the email right now.");
      setMessage(friendlyAuthError(err.message ?? "", err.code).replace("Something went wrong. Try again in a moment.", "We could not send the email right now. Try again in a few minutes."));
    }
  }

  return (
    <div role="status" className="notice notice-warn mx-auto flex w-full max-w-5xl flex-wrap items-center gap-3">
      <span className="font-medium">You have a pending invitation. Verify your email to accept.</span>
      {state === "sent" && <span className="text-ink-500">We sent a link to {email}. Open it in this browser.</span>}
      {state === "error" && <span className="text-ink-500">{message}</span>}
      {state !== "sent" && (
        <button onClick={send} disabled={state === "sending"} className="btn btn-outline btn-sm !py-1" aria-busy={state === "sending"}>
          {state === "sending" ? "Sending..." : "Send me a link"}
        </button>
      )}
    </div>
  );
}
