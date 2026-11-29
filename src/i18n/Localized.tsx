import type { ReactNode } from "react";
import { I18nProvider } from "./client";
import { getLocale } from "./server";

/** Server wrapper: puts the visitor's language in the client context. Render it inside a Suspense boundary. */
export default async function Localized({ children }: { children: ReactNode }) {
  return <I18nProvider locale={await getLocale()}>{children}</I18nProvider>;
}
