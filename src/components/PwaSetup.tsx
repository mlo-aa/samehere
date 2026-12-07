"use client";

import { useEffect, useSyncExternalStore } from "react";
import { useT } from "@/i18n/client";

interface InstallEvent extends Event { prompt(): Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> }

// "Not now" hides the install prompt for 30 days (a timestamp in localStorage, not a forever flag).
const KEY = "samehere.install-dismissed-at";
export const SNOOZE_MS = 30 * 24 * 60 * 60 * 1000;
export const isSnoozed = (stored: string | null, now: number): boolean => { const at = Number(stored); return Number.isFinite(at) && at > 0 && now - at < SNOOZE_MS; };
const readSnoozed = (): boolean => { try { return isSnoozed(localStorage.getItem(KEY), Date.now()); } catch { return snoozedThisSession; } };
let snoozedThisSession = false; // private mode: hide it until a reload at least
const snooze = () => { snoozedThisSession = true; try { localStorage.setItem(KEY, String(Date.now())); } catch { /* private mode */ } notify(); };

/** iPhone/iPad Safari: no install event exists, so the only way is Share -> Add to Home Screen. */
export const isIosBrowser = (ua: string, standalone: boolean): boolean => /iPad|iPhone|iPod/.test(ua) && !standalone && !/CriOS|FxiOS/.test(ua);

// The browser fires `beforeinstallprompt` once, early, so PwaSetup (always mounted in the layout) catches it and keeps it here for whichever
// page decides to offer the install (only the dashboard does, see InstallPrompt).
interface Store { event: InstallEvent | null; ios: boolean; standalone: boolean }
let store: Store = { event: null, ios: false, standalone: false };
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());
const set = (next: Partial<Store>) => { store = { ...store, ...next }; notify(); };
const subscribe = (cb: () => void) => { listeners.add(cb); return () => { listeners.delete(cb); }; };

/** Registers the service worker (production only) and keeps the browser's install event. It renders nothing. */
export default function PwaSetup() {
  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => undefined);
    const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
    const first = requestAnimationFrame(() => set({ standalone, ios: isIosBrowser(navigator.userAgent, standalone) }));
    const onPrompt = (e: Event) => { e.preventDefault(); set({ event: e as InstallEvent }); };
    const onInstalled = () => set({ event: null, standalone: true });
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => { cancelAnimationFrame(first); window.removeEventListener("beforeinstallprompt", onPrompt); window.removeEventListener("appinstalled", onInstalled); };
  }, []);
  return null;
}

/**
 * "Install app", offered on the dashboard only once the person has an organization and nothing else is asking for attention (`blocked`).
 * "Not now" hides it for 30 days. Where the browser allows it (Chrome/Edge/Android) it installs; on iPhone it explains Share -> Add to Home Screen.
 */
export function InstallPrompt({ blocked = false }: { blocked?: boolean }) {
  const t = useT();
  const s = useSyncExternalStore(subscribe, () => store, () => store);
  const snoozed = useSyncExternalStore(subscribe, readSnoozed, () => true); // on the server it counts as hidden: nothing flashes
  if (blocked || snoozed || s.standalone || (!s.event && !s.ios)) return null;
  async function install() {
    if (!s.event) return;
    await s.event.prompt();
    await s.event.userChoice.catch(() => undefined);
    set({ event: null });
  }
  return (
    <div role="region" aria-label={t("Install app")} className="notice flex flex-wrap items-center justify-between gap-2 text-sm">
      <p className="min-w-0 flex-1">{s.event ? t("Install samehere on your device for quick access.") : t("To install: tap Share, then Add to Home Screen.")}</p>
      <div className="flex gap-2">
        {s.event && <button type="button" onClick={install} className="btn btn-primary btn-sm">{t("Install app")}</button>}
        <button type="button" onClick={snooze} className="btn btn-outline btn-sm">{t("Not now")}</button>
      </div>
    </div>
  );
}

/** Test hook: forget what this page load learned. */
export const resetInstallStore = () => { store = { event: null, ios: false, standalone: false }; snoozedThisSession = false; notify(); };
