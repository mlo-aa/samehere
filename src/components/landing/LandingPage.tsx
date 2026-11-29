import Link from "next/link";
import { I18nProvider } from "@/i18n/client";
import { translator, type Locale } from "@/i18n";
import HowItWorks from "./HowItWorks";
import { Bento, DemoVideo, FinalCta, Hero, IdeasWithPattern, Security, SiteFooter, Stack, Statement } from "./Sections";

/** The whole landing for one language. Static: nothing here reads the request. */
export default function LandingPage({ locale }: { locale: Locale }) {
  const t = translator(locale);
  const actions = (
    <div className="flex flex-wrap justify-center gap-3">
      <Link href="/login" className="btn btn-primary">{t("Create an account")}</Link>
      <Link href="#how" className="btn btn-ghost">{t("See how it works")}</Link>
    </div>
  );
  return (
    <I18nProvider locale={locale}>
      <div lang={locale}>
      <noscript><style>{".reveal{opacity:1!important;transform:none!important}"}</style></noscript>
      <Hero actions={actions} t={t} />
      <DemoVideo t={t} />
      <Statement t={t} />
      <Bento t={t} />
      <IdeasWithPattern t={t} />
      <HowItWorks />
      <Security t={t} />
      <Stack t={t} />
      <FinalCta actions={actions} t={t} />
      <SiteFooter t={t} />
      </div>
    </I18nProvider>
  );
}
