import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PublicProfileView } from "@/components/PublicProfileView";
import { PageSkeleton } from "@/components/ui/Skeleton";
import { getLocale, getT } from "@/i18n/server";
import { loadProfileBySlug } from "@/server/publicPageLoad";

// Public and read-only. It exists only while the community turns its profile on; otherwise it is a 404, the same as an unknown slug.
export async function generateMetadata(props: PageProps<"/c/[slug]">): Promise<Metadata> {
  const { slug } = await props.params;
  const t = await getT();
  const r = await loadProfileBySlug(slug);
  if (r.kind !== "ok") return { title: t("Public profile"), robots: { index: false, follow: false } };
  const title = t("Public profile of {org}", { org: r.data.orgName });
  const description = r.data.description?.slice(0, 200) || t("Verified payments, on-chain, open to anyone.");
  return { title, description, openGraph: { title, description, type: "website" }, twitter: { card: "summary_large_image", title, description } };
}

export default function PublicProfilePage(props: PageProps<"/c/[slug]">) {
  return <Suspense fallback={<PageSkeleton />}><Content params={props.params} /></Suspense>;
}

async function Content({ params }: { params: PageProps<"/c/[slug]">["params"] }) {
  const { slug } = await params;
  const t = await getT();
  const locale = await getLocale();
  const r = await loadProfileBySlug(slug);
  if (r.kind === "unavailable") return <div className="page"><p className="notice">{t("This page is not available right now.")}</p></div>;
  if (r.kind === "missing") notFound();
  return <PublicProfileView d={r.data} locale={locale} />;
}
