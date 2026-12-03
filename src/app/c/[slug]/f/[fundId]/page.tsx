import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PublicFundView } from "@/components/PublicProfileView";
import { PageSkeleton } from "@/components/ui/Skeleton";
import { getLocale, getT } from "@/i18n/server";
import { loadFundBySlug } from "@/server/publicPageLoad";

export async function generateMetadata(props: PageProps<"/c/[slug]/f/[fundId]">): Promise<Metadata> {
  const { slug, fundId } = await props.params;
  const t = await getT();
  const r = await loadFundBySlug(slug, fundId);
  if (r.kind !== "ok") return { title: t("Public fund"), robots: { index: false, follow: false } };
  const title = `${r.data.fund.name} · ${r.data.orgName}`;
  const description = r.data.fund.description?.slice(0, 200) || t("Verified payments, on-chain, open to anyone.");
  return { title, description, openGraph: { title, description, type: "website" }, twitter: { card: "summary_large_image", title, description } };
}

export default function PublicFundPage(props: PageProps<"/c/[slug]/f/[fundId]">) {
  return <Suspense fallback={<PageSkeleton />}><Content params={props.params} /></Suspense>;
}

async function Content({ params }: { params: PageProps<"/c/[slug]/f/[fundId]">["params"] }) {
  const { slug, fundId } = await params;
  const t = await getT();
  const locale = await getLocale();
  const r = await loadFundBySlug(slug, fundId);
  if (r.kind === "unavailable") return <div className="page"><p className="notice">{t("This page is not available right now.")}</p></div>;
  if (r.kind === "missing") notFound();
  return <PublicFundView d={r.data} locale={locale} />;
}
