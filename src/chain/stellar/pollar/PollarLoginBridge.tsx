"use client";

// Sign in with the wallet: ONE step instead of two. The person types their email and the code Pollar sends, Pollar opens their Stellar wallet,
// the wallet signs a one-time challenge, and the server (after asking Pollar who owns that wallet) opens the samehere session. This file imports
// the Pollar SDK, so it is loaded on demand by src/app/login/PollarLogin.tsx and only on the login page.
//
// Nothing happens by itself: a Pollar session left in this browser by someone else never signs anybody in without a click.
import { PollarProvider, usePollar, walletNotReadyReason } from "@pollar/react";
import "@pollar/react/styles.css"; // the SDK does not inject its modal styles
import { useCallback, useEffect, useRef, useState } from "react";
import { safeNext } from "@/lib/authForm";
import { useT } from "@/i18n/client";
import { POLLAR_KEY } from "./config";
import { sessionMethod } from "./loginMethod";
import { forgetPollarSession } from "./pollarSession";
import { bytesToBase64 } from "./prepare";
import { walletLog } from "./walletLog";

async function postJson<T>(url: string, body: unknown): Promise<{ ok: boolean; body: T }> {
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { ok: res.ok, body: (await res.json().catch(() => ({}))) as T };
}

/** Where to go afterwards: the ?next= of the login page when it is a path of this site, else the app. Read when needed, never during render. */
const nextPath = () => safeNext(new URLSearchParams(window.location.search).get("next") ?? "/app", window.location.origin);

function Inner() {
  const t = useT();
  const p = usePollar();
  const pRef = useRef(p);
  useEffect(() => { pRef.current = p; });
  const [wanted, setWanted] = useState(false); // the person clicked: only then do we go on
  const [error, setError] = useState("");
  const [working, setWorking] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const created = useRef(false);
  const ran = useRef("");

  const wallet = p.isAuthenticated ? p.wallets.find((w) => w.chain === "STELLAR") ?? null : null;
  const ready = !!wallet && walletNotReadyReason(wallet, "STELLAR") === null;
  const mail = p.isAuthenticated ? p.getClient().getUserProfile()?.mail?.trim().toLowerCase() || "" : "";

  // A person with a Pollar session and no Stellar wallet yet gets one (once).
  const { createWallet } = p;
  useEffect(() => {
    if (!wanted || !p.isAuthenticated || wallet || created.current) return;
    created.current = true;
    setWorking(true);
    createWallet().catch(() => { setError("We could not set up your wallet. Try again."); setWorking(false); });
  }, [wanted, p.isAuthenticated, wallet, createWallet]);

  useEffect(() => {
    if (!wanted || !ready || !wallet || !mail) return;
    const key = `${wallet.address}:${attempt}`;
    if (ran.current === key) return; // StrictMode / re-render: one attempt, once
    ran.current = key;
    let cancelled = false;
    (async () => {
      setWorking(true); setError("");
      try {
        const address = wallet.address;
        const ch = await postJson<{ nonce?: string; message?: string; error?: string }>("/api/auth/pollar/challenge", { wallet: address });
        if (!ch.ok || !ch.body.nonce || !ch.body.message) throw new Error(ch.body.error ?? "challenge");
        const proof = await pRef.current.getClient().stellar.sep53.signMessage(ch.body.message);
        const signature = bytesToBase64(Uint8Array.from(Buffer.from((proof as unknown as { signature: string }).signature, "base64")));
        const method = sessionMethod(wallet.custody === "internal" ? wallet.provider : null);
        const done = await postJson<{ error?: string }>("/api/auth/pollar", { email: mail, wallet: address, nonce: ch.body.nonce, signature, ...(method ? { method } : {}) });
        if (!done.ok) throw new Error(done.body.error ?? "Could not sign you in");
        if (!cancelled) window.location.assign(nextPath()); // a full load, so the server sees the new session cookie
      } catch (e) {
        walletLog("signing in with the wallet failed", { message: e instanceof Error ? e.message : String(e) }, "error");
        if (!cancelled) { setError(e instanceof Error && e.message && e.message !== "challenge" ? e.message : "Could not sign you in"); setWorking(false); }
      }
    })();
    return () => { cancelled = true; };
  }, [wanted, ready, wallet, mail, attempt]);

  const start = () => { setError(""); setWanted(true); if (!p.isAuthenticated) p.openLoginModal(); };
  const another = useCallback(() => {
    void Promise.resolve(pRef.current.logout()).catch(() => undefined);
    forgetPollarSession();
    created.current = false; ran.current = ""; setWanted(false); setWorking(false); setError("");
  }, []);
  const retry = () => { ran.current = ""; setError(""); setAttempt((n) => n + 1); };

  const busy = working && !error;
  return (
    <div className="flex flex-col gap-2">
      <button type="button" onClick={start} disabled={busy} aria-busy={busy} className="btn btn-primary" data-testid="pollar-login">
        {busy ? t("Signing you in...") : p.isAuthenticated && mail ? t("Continue as {email}", { email: mail }) : t("Enter with the email code")}
      </button>
      {p.isAuthenticated && !busy && <button type="button" onClick={another} className="link self-start text-sm">{t("Use another email")}</button>}
      {error && (
        <div role="alert" className="notice notice-danger flex flex-wrap items-center justify-between gap-2">
          <span>{t(error)}</span>
          {ready && <button type="button" onClick={retry} className="btn btn-outline btn-sm">{t("Retry")}</button>}
        </div>
      )}
    </div>
  );
}

export default function PollarLoginBridge() {
  return <PollarProvider client={{ apiKey: POLLAR_KEY }}><Inner /></PollarProvider>;
}
