// i18n core, pure (no React, no Next): locale parsing, negotiation and the translator. The English text IS the key: `t("Sign in")`
// returns it unchanged in English and looks it up in `es.ts` for Spanish. A missing Spanish entry falls back to English, and a test
// fails if any `t("...")` literal in the source has no Spanish entry, so nothing ships half translated.
import { es } from "./es";

export const LOCALES = ["en", "es"] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "en";
export const LOCALE_COOKIE = "samehere-lang";
export const COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

export const parseLocale = (v: string | null | undefined): Locale | null => (v === "en" || v === "es" ? v : null);

/** First supported language of an Accept-Language header (or navigator.language), by the order of preference. Anything else: English. */
export function negotiate(header: string | null | undefined): Locale {
  if (!header) return DEFAULT_LOCALE;
  const ranked = header.split(",").map((part, i) => {
    const [tag, ...params] = part.trim().split(";");
    const q = Number(/q=([0-9.]+)/.exec(params.join(";"))?.[1] ?? 1);
    return { lang: tag.trim().toLowerCase().split("-")[0], q: Number.isFinite(q) ? q : 0, i };
  }).filter((x) => x.q > 0).sort((a, b) => b.q - a.q || a.i - b.i);
  for (const { lang } of ranked) { const l = parseLocale(lang); if (l) return l; }
  return DEFAULT_LOCALE;
}

/** Cookie first, then the browser's language. */
export const resolveLocale = (cookie: string | null | undefined, acceptLanguage: string | null | undefined): Locale => parseLocale(cookie) ?? negotiate(acceptLanguage);

export type Vars = Record<string, string | number>;
export type T = (key: string, vars?: Vars) => string;

const fill = (s: string, vars?: Vars) => (vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s);

export function translator(locale: Locale): T {
  return (key, vars) => fill(locale === "es" ? (es[key] ?? key) : key, vars);
}

export const COPY_LOCALE_TAG: Record<Locale, string> = { en: "en-US", es: "es" };
