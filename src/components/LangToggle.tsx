"use client";

import { usePathname, useRouter } from "next/navigation";
import { LOCALES, parseLocale, type Locale } from "@/i18n";
import { saveLocale, useLocale } from "@/i18n/client";

const LABEL: Record<Locale, string> = { en: "EN", es: "ES" };
// The accessible name starts with the visible text ("EN"), as WCAG 2.5.3 asks.
const NAME: Record<Locale, string> = { en: "EN, English", es: "ES, Español" };

/** EN / ES switch. Saves the choice in a cookie (one year) and re-renders; the landing is static per language, so it reloads. */
export default function LangToggle({ landing = false, className = "" }: { landing?: boolean; className?: string }) {
  const router = useRouter();
  const path = usePathname();
  // On /l/<locale> the route decides the language (the cookie may disagree): the switch shows the route's language.
  const routeLocale = path.startsWith("/l/") ? parseLocale(path.split("/")[2] ?? "") : null;
  const fromContext = useLocale();
  const current = routeLocale ?? fromContext;
  // "/" is the static landing (rewritten by the proxy) and /l/* is the landing itself: both are static per language, so they reload.
  const isLanding = landing || path === "/" || path.startsWith("/l/");
  function pick(l: Locale) {
    if (l === current) return;
    saveLocale(l);
    if (path.startsWith("/l/")) window.location.replace(`${window.location.origin}/`); // the cookie now decides which static page the proxy serves
    else if (isLanding) window.location.reload();
    else router.refresh();
  }
  return (
    <div role="group" aria-label="Language / Idioma" className={`inline-flex rounded-full border border-stone bg-white p-0.5 text-xs font-medium ${className}`}>
      {LOCALES.map((l) => (
        <button key={l} type="button" lang={l} aria-label={NAME[l]} aria-pressed={current === l} onClick={() => pick(l)}
          className={`min-h-11 rounded-full px-3 py-1 transition-colors ${current === l ? "bg-ink text-white" : "text-ink-500 hover:text-ink"}`}>{LABEL[l]}</button>
      ))}
    </div>
  );
}
