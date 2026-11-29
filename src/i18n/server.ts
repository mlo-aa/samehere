import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { LOCALE_COOKIE, resolveLocale, translator, type Locale, type T } from "./index";

/** The visitor's language: the `samehere-lang` cookie, else the browser's. Reading it makes the caller dynamic (use inside Suspense). */
export const getLocale = cache(async (): Promise<Locale> => resolveLocale((await cookies()).get(LOCALE_COOKIE)?.value, (await headers()).get("accept-language")));
export const getT = async (): Promise<T> => translator(await getLocale());
