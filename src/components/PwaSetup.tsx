"use client";

import { useEffect, useState } from "react";
import { useT } from "@/i18n/client";

interface InstallEvent extends Event { prompt(): Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> }
const KEY = "samehere.install-dismissed";
const read = (): boolean => { try { return localStorage.getItem(KEY) === "1"; } catch { return false; } };
const write = () => { try { localStorage.setItem(KEY, "1"); } catch { /* private mode: the banner just comes back */ } };

/** iPhone/iPad Safari: no install event exists, so the only way is Share -> Add to Home Screen. */
export const isIosBrowser = (ua: string, standalone: boolean): boolean => /iPad|iPhone|iPod/.test(ua) && !standalone && !/CriOS|FxiOS/.test(ua);

/** Registers the service worker (production only) and offers "Install app" where the browser allows it. */
export default function PwaSetup() {
  const t = useT();
  const [event, setEvent] = useState<InstallEvent | null>(null);
  const [ios, setIos] = useState(false);
  const [hidden, setHidden] = useState(true);

  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => undefined);
    const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
    const first = requestAnimationFrame(() => { setHidden(standalone || read()); setIos(isIosBrowser(navigator.userAgent, standalone)); });
    const onPrompt = (e: Event) => { e.preventDefault(); setEvent(e as InstallEvent); };
    const onInstalled = () => { setEvent(null); setHidden(true); };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => { cancelAnimationFrame(first); window.removeEventListener("beforeinstallprompt", onPrompt); window.removeEventListener("appinstalled", onInstalled); };
  }, []);

  if (hidden || (!event && !ios)) return null;
  const dismiss = () => { write(); setHidden(true); };
  async function install() {
    if (!event) return;
    await event.prompt();
    await event.userChoice.catch(() => undefined);
    setEvent(null);
  }
  return (
    <div role="region" aria-label={t("Install app")} className="mx-auto flex w-full max-w-[90rem] flex-wrap items-center justify-between gap-2 px-4 py-2 text-sm sm:px-6">
      <p className="min-w-0 flex-1">{event ? t("Install samehere on your device for quick access.") : t("To install: tap Share, then Add to Home Screen.")}</p>
      <div className="flex gap-2">
        {event && <button type="button" onClick={install} className="btn btn-primary btn-sm">{t("Install app")}</button>}
        <button type="button" onClick={dismiss} className="btn btn-outline btn-sm">{t("Not now")}</button>
      </div>
    </div>
  );
}
