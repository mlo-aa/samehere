"use client";

import { useRouter } from "next/navigation";
import { LOCALES, type Locale } from "@/i18n";
import { saveLocale, useLocale } from "@/i18n/client";

const LABEL: Record<Locale, string> = { en: "EN", es: "ES" };
const NAME: Record<Locale, string> = { en: "English", es: "Español" };

/** EN / ES switch. Saves the choice in a cookie (one year) and re-renders; the landing is static per language, so it reloads. */
export default function LangToggle({ landing = false, className = "" }: { landing?: boolean; className?: string }) {
  const router = useRouter();
  const current = useLocale();
  function pick(l: Locale) {
    if (l === current) return;
    saveLocale(l);
    if (landing) window.location.reload(); else router.refresh();
  }
  return (
    <div role="group" aria-label="Language / Idioma" className={`inline-flex rounded-full border border-stone bg-white p-0.5 text-xs font-medium ${className}`}>
      {LOCALES.map((l) => (
        <button key={l} type="button" lang={l} aria-label={NAME[l]} aria-pressed={current === l} onClick={() => pick(l)}
          className={`rounded-full px-2.5 py-1 transition-colors ${current === l ? "bg-ink text-white" : "text-ink-500 hover:text-ink"}`}>{LABEL[l]}</button>
      ))}
    </div>
  );
}
