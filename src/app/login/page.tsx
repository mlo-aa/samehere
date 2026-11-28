"use client";

import { useState } from "react";
import { BRAND } from "@/config/brand";
import { createSupabaseBrowser } from "@/lib/supabase/client";
import { getSupabaseEnv } from "@/lib/supabase/env";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [message, setMessage] = useState("");
  const configured = getSupabaseEnv() !== null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setState("sending");
    try {
      const next = new URLSearchParams(window.location.search).get("next") ?? "/";
      const { error } = await createSupabaseBrowser().auth.signInWithOtp({
        email,
        options: { emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}` },
      });
      if (error) throw error;
      setState("sent");
    } catch (err) {
      setState("error");
      setMessage((err as Error).message);
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-4 p-6">
      <h1 className="text-4xl font-semibold tracking-tighter">Sign in to {BRAND.name}</h1>
      <p className="text-ink-500">We email you a link. No passwords.</p>
      {!configured && <p className="rounded-2xl bg-lime-200 p-3 text-sm">Supabase is not configured in this environment.</p>}
      {state === "sent" ? (
        <p className="rounded-3xl border border-stone bg-off p-4">Check your inbox. The link signs you in on this device.</p>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-3">
          <input
            type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@community.org"
            className="rounded-full border border-stone bg-off px-5 py-3"
          />
          <button disabled={!configured || state === "sending"} className="rounded-full bg-lime px-5 py-3 font-medium text-ink disabled:opacity-40">
            {state === "sending" ? "Sending..." : "Email me a link"}
          </button>
          {state === "error" && <p className="text-sm text-red-700">{message}</p>}
        </form>
      )}
    </main>
  );
}
