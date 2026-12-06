"use client";

import { useEffect, useState } from "react";
import { registerPasskey, passkeyErrorText, useSupportsPasskeys } from "@/components/PasskeyButtons";
import { useToast } from "@/components/ui/Toaster";
import { cavosPasskeyEnabled } from "@/chain/stellar/cavos/config";
import { useCavosWallet } from "@/chain/stellar/cavos/CavosWallet";
import { useT } from "@/i18n/client";
import { createSupabaseBrowser } from "@/lib/supabase/client";

// "Create your passkey to sign in faster": offered ONCE, right after someone signs in with a password. It never comes back: whatever the
// person does (create it, skip it, close it), the answer is remembered in this browser. People who already have a passkey never see it.
const PENDING = "samehere:passkey-offer-pending"; // sessionStorage: this visit came from a password sign-in
const SEEN = "samehere:passkey-offer-seen";       // localStorage: the offer was already shown in this browser

const read = (store: "session" | "local", key: string): string | null => {
  try { return (store === "session" ? window.sessionStorage : window.localStorage).getItem(key); } catch { return null; }
};
const write = (store: "session" | "local", key: string, value: string | null) => {
  try { const s = store === "session" ? window.sessionStorage : window.localStorage; if (value === null) s.removeItem(key); else s.setItem(key, value); } catch { /* private mode: the offer just may come back */ }
};

/** Called by the login form after a successful password sign-in. */
export const markPasskeyOfferPending = () => { if (read("local", SEEN) !== "1") write("session", PENDING, "1"); };

export default function PasskeyOffer() {
  const t = useT();
  const toast = useToast();
  const enabled = cavosPasskeyEnabled();
  const supported = useSupportsPasskeys() && enabled;
  const wallet = useCavosWallet();
  const [appDone, setAppDone] = useState(false); // the sign-in passkey exists; only the wallet one may still be pending
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!supported || read("session", PENDING) !== "1" || read("local", SEEN) === "1") return;
    let cancelled = false;
    (async () => {
      try {
        // RLS: only this person's own passkeys. Somebody who already has one does not need the offer.
        const { data } = await createSupabaseBrowser().from("user_passkeys").select("id").limit(1);
        write("session", PENDING, null);
        if (cancelled) return;
        if ((data ?? []).length > 0) { write("local", SEEN, "1"); return; }
        write("local", SEEN, "1"); // shown once, whatever happens next
        setOpen(true);
      } catch { /* the offer is a nicety: never get in the way */ }
    })();
    return () => { cancelled = true; };
  }, [supported]);

  async function create() {
    setBusy(true); setError("");
    let step: "login" | "wallet" = appDone ? "wallet" : "login";
    try {
      if (!appDone) { await registerPasskey(); setAppDone(true); toast.success(t("Passkey added")); } // 1. the one that signs you in
      step = "wallet";
      // 2. the wallet's own passkey, with the same function as the "Add passkey" button of the wallet card (Cavos enrollPasskeyDefault)
      if (wallet.phase === "ready" && wallet.passkeySupported && !wallet.passkeyReady) await wallet.enrollPasskey();
      setOpen(false);
    } catch (e) {
      // the sign-in passkey has friendly texts; the wallet's passkey shows Cavos' own message
      setError(step === "login" ? passkeyErrorText(e, t) : (e instanceof Error && e.message) || t("We could not add your passkey. Try again."));
    } finally {
      setBusy(false);
    }
  }
  if (!open) return null;
  return (
    <section aria-labelledby="passkey-offer" className="card card-pad flex flex-col gap-3" data-testid="passkey-offer">
      <h2 id="passkey-offer" className="text-xl font-semibold tracking-tight">{t("Create your passkey to sign in faster")}</h2>
      <p className="hint !text-sm">{t("Use your fingerprint, face or device PIN: no password to type. You can add one later in your account settings.")}</p>
      {error && <p role="alert" className="notice notice-danger">{error}</p>}
      <div className="flex flex-wrap gap-3">
        <button type="button" onClick={create} disabled={busy} aria-busy={busy} className="btn btn-primary">{busy ? t("Working...") : t("Create passkey")}</button>
        <button type="button" onClick={() => setOpen(false)} disabled={busy} className="btn btn-outline">{t("Not now")}</button>
      </div>
    </section>
  );
}
