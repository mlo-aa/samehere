import type { Metadata } from "next";
import { notFound } from "next/navigation";
import LandingPage from "@/components/landing/LandingPage";
import { BRAND } from "@/config/brand";
import { openGraphBase } from "@/config/seo";
import { LOCALES, parseLocale, translator } from "@/i18n";

export const generateStaticParams = () => LOCALES.map((locale) => ({ locale }));

export async function generateMetadata({ params }: PageProps<"/l/[locale]">): Promise<Metadata> {
  const locale = parseLocale((await params).locale);
  if (!locale) return { robots: { index: false } };
  const description = translator(locale)(BRAND.tagline);
  return {
    description,
    alternates: { canonical: "/" },
    openGraph: { ...openGraphBase, description, locale: locale === "es" ? "es_CR" : "en_US", url: "/" },
  };
}

export default async function LocalizedLanding({ params }: PageProps<"/l/[locale]">) {
  const locale = parseLocale((await params).locale);
  if (!locale) notFound();
  return <LandingPage locale={locale} />;
}
