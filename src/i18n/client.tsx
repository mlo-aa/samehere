"use client";

import { createContext, useContext, useEffect, useMemo, useSyncExternalStore, type ReactNode } from "react";
import { COOKIE_MAX_AGE, DEFAULT_LOCALE, LOCALE_COOKIE, resolveLocale, translator, type Locale, type T } from "./index";

const Ctx = createContext<Locale | null>(null);

/** The server knows the cookie, so it tells the client which language to render (no flash). */
export function I18nProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  useEffect(() => { document.documentElement.lang = locale; }, [locale]);
  return <Ctx.Provider value={locale}>{children}</Ctx.Provider>;
}

/** Saves the language choice for a year. */
export function saveLocale(l: Locale) {
  document.cookie = `${LOCALE_COOKIE}=${l}; path=/; max-age=${COOKIE_MAX_AGE}; samesite=lax`;
}

const readCookie = (): string | null => {
  try { return new RegExp(`(?:^|; )${LOCALE_COOKIE}=([^;]*)`).exec(document.cookie)?.[1] ?? null; } catch { return null; }
};
const subscribe = () => () => undefined;
const clientLocale = (): Locale => resolveLocale(readCookie(), typeof navigator === "undefined" ? null : navigator.languages?.join(",") ?? navigator.language);

/** Inside a provider: the server's choice. Outside (error and 404 pages): the cookie / browser language, after hydration. */
export function useLocale(): Locale {
  const fromServer = useContext(Ctx);
  const fromClient = useSyncExternalStore(subscribe, clientLocale, () => DEFAULT_LOCALE);
  return fromServer ?? fromClient;
}

export function useT(): T {
  const locale = useLocale();
  return useMemo(() => translator(locale), [locale]);
}
