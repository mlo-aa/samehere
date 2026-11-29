import { COPY_LOCALE_TAG, type Locale } from "@/i18n";

/**
 * A timestamp that renders the same on the server and in the browser (so hydration never differs): fixed locale and time zone,
 * labelled "UTC". Use it in anything that is rendered on the server AND hydrated in the client.
 */
const FORMATS = new Map<Locale, Intl.DateTimeFormat>();
const formatFor = (l: Locale) => {
  let f = FORMATS.get(l);
  if (!f) { f = new Intl.DateTimeFormat(COPY_LOCALE_TAG[l], { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", hour12: l === "en", timeZone: "UTC" }); FORMATS.set(l, f); }
  return f;
};
export function formatUtc(iso: string | number | Date, locale: Locale = "en"): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? (locale === "es" ? "hora desconocida" : "unknown time") : `${formatFor(locale).format(d)} UTC`;
}

/** Time of day in the visitor's own time zone. Only for client-side values that never render on the server (no hydration risk). */
export const formatClock = (iso: string | number | Date, locale: Locale = "en"): string => new Date(iso).toLocaleTimeString(COPY_LOCALE_TAG[locale]);
