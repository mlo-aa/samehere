"use client";

import { browserSupportsWebAuthn, startAuthentication, startRegistration } from "@simplewebauthn/browser";
import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { useToast } from "@/components/ui/Toaster";
import { useT } from "@/i18n/client";
import { cavosDebugEnabled } from "@/chain/stellar/cavos/config";
import { safeNext } from "@/lib/authForm";

const subscribe = () => () => undefined;
/** After hydration only: on the server (and in the first render) we do not know, so nothing flashes. */
export const useSupportsPasskeys = () => useSyncExternalStore(subscribe, () => browserSupportsWebAuthn(), () => false);

async function post<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) });
  const json = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(json.error ?? "Something went wrong");
  return json;
}

/** The browser says "NotAllowedError" when the person closes the prompt: that is not an error to shout about. */
const cancelled = (e: unknown) => (e as { name?: string })?.name === "NotAllowedError" || (e as { name?: string })?.name === "AbortError";

/** Creates a passkey for the signed-in person (the browser asks for fingerprint, face or PIN). Throws what the browser or the server says. */
export async function registerPasskey(): Promise<void> {
  const options = await post<Parameters<typeof startRegistration>[0]["optionsJSON"]>("/api/passkeys/register/options");
  const response = await startRegistration({ optionsJSON: options });
  await post("/api/passkeys/register/verify", { response });
}

/**
 * What to show when adding the WALLET's passkey (Cavos enrollPasskeyDefault) fails. The vault's own text ("aes/gcm: invalid ghash tag") means the key
 * stored on this device no longer matches the record made when the wallet was created: say that in plain words. On previews the raw text follows in
 * brackets, so a bug report still carries it.
 */
export function walletPasskeyErrorText(e: unknown, t: (k: string) => string, debug: boolean = cavosDebugEnabled()): string {
  if (cancelled(e)) return t("Passkey cancelled. You can try again.");
  const raw = e instanceof Error ? e.message : typeof e === "string" ? e : "";
  const text = /ghash|aes\/gcm|invalid.*tag/i.test(raw)
    ? t("We could not add your passkey: the wallet key saved on this device does not match its record. Reload the page and try once more. If it fails again, this wallet cannot get a passkey from this device (a known problem of the wallet provider).")
    : /not logged in|appId/i.test(raw) ? t("Your wallet is not open yet. Wait a moment and try again.")
    : t("We could not add your passkey. Try again.");
  return debug && raw ? `${text} [${raw}]` : text;
}

/** A short sentence for the person: closing the prompt is not an error, and nothing technical ever reaches the screen. */
export function passkeyErrorText(e: unknown, t: (k: string) => string): string {
  if (cancelled(e)) return t("Passkey cancelled. You can try again.");
  if ((e as { name?: string })?.name === "InvalidStateError") return t("This device already has a passkey for samehere.");
  const msg = e instanceof Error ? e.message : "";
  return /^[A-Z][^{}\n]{0,90}$/.test(msg) && !/Error|Exception|undefined|null/.test(msg) ? t(msg) : t("We could not use the passkey. Try again or use your password.");
}

/** /login: no email needed. The server verifies the assertion and creates the session; we then load the next page so it sees the cookies. */
export function PasskeyLoginButton({ primary = false }: { primary?: boolean }) {
  const t = useT();
  const supported = useSupportsPasskeys();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // After a successful sign-in the page navigates away with `busy` still on. Coming back (Back button, bfcache) restores that frozen state:
  // a "Working..." button that nothing is working on. `pageshow` fires on every restore, so clear it there.
  useEffect(() => {
    const reset = (e: PageTransitionEvent) => { if (e.persisted) setBusy(false); };
    window.addEventListener("pageshow", reset);
    return () => window.removeEventListener("pageshow", reset);
  }, []);
  if (!supported) return null;
  async function go() {
    setBusy(true); setError("");
    try {
      const options = await post<Parameters<typeof startAuthentication>[0]["optionsJSON"]>("/api/passkeys/login/options");
      const response = await startAuthentication({ optionsJSON: options });
      await post("/api/passkeys/login/verify", { response });
      window.location.assign(safeNext(new URLSearchParams(window.location.search).get("next") ?? "/app", window.location.origin));
    } catch (e) {
      setError(cancelled(e) ? t("Passkey cancelled. You can try again or use your password.") : passkeyErrorText(e, t));
      setBusy(false);
    }
  }
  return (
    <div className="flex flex-col gap-2">
      <button type="button" onClick={go} disabled={busy} aria-busy={busy} className={`btn ${primary ? "btn-primary" : "btn-outline"}`}>{busy ? t("Working...") : t("Sign in with passkey")}</button>
      {error && <p role="alert" className="notice notice-danger">{error}</p>}
    </div>
  );
}

export interface PasskeyItem { id: string; createdAt: string; lastUsedAt: string | null; transports: string[] }

/** Account settings: list, add and remove the signed-in user's own passkeys. */
export function PasskeyManager({ items, locale }: { items: PasskeyItem[]; locale: string }) {
  const t = useT();
  const router = useRouter();
  const toast = useToast();
  const supported = useSupportsPasskeys();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const fmt = (iso: string) => new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" }).format(new Date(iso));

  async function add() {
    setBusy("add"); setError("");
    try {
      await registerPasskey();
      toast.success(t("Passkey added"));
      router.refresh();
    } catch (e) {
      setError(passkeyErrorText(e, t));
    } finally { setBusy(""); }
  }
  async function remove(id: string) {
    setBusy(id); setError("");
    try {
      const res = await fetch(`/api/passkeys/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "Something went wrong");
      toast.success(t("Passkey removed"));
      router.refresh();
    } catch (e) { setError(t((e as Error).message)); } finally { setBusy(""); }
  }

  return (
    <section className="card card-pad flex flex-col gap-4" aria-labelledby="passkeys-title">
      <div>
        <h2 id="passkeys-title" className="text-xl font-semibold tracking-tight">{t("Passkeys")}</h2>
        <p className="page-help">{t("Sign in with your fingerprint, face or device PIN, with no password and no email. Optional: your password and email links keep working.")}</p>
      </div>
      {items.length === 0 ? <p className="hint">{t("No passkeys yet.")}</p> : (
        <ul className="flex flex-col gap-2">
          {items.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone bg-white px-3 py-2 text-sm">
              <span className="min-w-0">
                <span className="block font-medium">{t("Passkey added on {date}", { date: fmt(p.createdAt) })}</span>
                <span className="hint">{p.lastUsedAt ? t("Last used {date}", { date: fmt(p.lastUsedAt) }) : t("Never used")}{p.transports.includes("internal") ? ` · ${t("This device")}` : p.transports.includes("hybrid") ? ` · ${t("Phone or tablet")}` : p.transports.includes("usb") || p.transports.includes("nfc") ? ` · ${t("Security key")}` : ""}</span>
              </span>
              <button type="button" onClick={() => remove(p.id)} disabled={!!busy} aria-busy={busy === p.id} className="btn btn-outline btn-sm">{busy === p.id ? t("Working...") : t("Remove")}</button>
            </li>
          ))}
        </ul>
      )}
      {supported ? (
        <div><button type="button" onClick={add} disabled={!!busy} aria-busy={busy === "add"} className="btn btn-primary">{busy === "add" ? t("Working...") : t("Add passkey")}</button></div>
      ) : <p className="notice">{t("This browser does not support passkeys.")}</p>}
      {error && <p role="alert" className="notice notice-danger break-words">{error}</p>}
    </section>
  );
}
