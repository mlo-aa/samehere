import { Suspense } from "react";
import { notFound } from "next/navigation";
import Link from "next/link";
import PageHeader from "@/components/ui/PageHeader";
import { PageSkeleton } from "@/components/ui/Skeleton";
import { logoUrlOf } from "@/domain/orgProfile";
import { getT } from "@/i18n/server";
import { getSupabaseEnv } from "@/lib/supabase/env";
import { getOrgContext } from "@/server/context";
import { HttpError } from "@/server/http";
import ProfileForm from "./ProfileForm";
import PublicPageCard from "./PublicPageCard";

export default function SettingsPage(props: PageProps<"/orgs/[id]/settings">) {
  return <Suspense fallback={<PageSkeleton narrow />}><Content params={props.params} /></Suspense>;
}

async function Content({ params }: { params: PageProps<"/orgs/[id]/settings">["params"] }) {
  const { id } = await params;
  const t = await getT();
  let ctx;
  try { ctx = await getOrgContext(id); } catch (e) { if (e instanceof HttpError) notFound(); throw e; }
  if (ctx.member.role !== "admin") return <div className="page"><p className="notice">{t("Only administrators can edit the community profile.")}</p></div>;
  const { data: funds } = await ctx.supabase.from("funds").select("id, name, public_profile").eq("org_id", id).order("created_at");
  return (
    <div className="page page-narrow">
      <Link href={`/orgs/${id}`} className="back-link">{t("Back")}</Link>
      <PageHeader title={t("Community settings")} help={t("Optional. Your name, a short description and a logo appear on the overview, the finance dashboard and the reports.")} />
      <ProfileForm orgId={id} initial={{ name: ctx.org.name, description: ctx.org.description ?? "", logoUrl: logoUrlOf(getSupabaseEnv()?.url, ctx.org.logo_path), links: (ctx.org.links ?? []).map((l) => l.url) }} />
      <PublicPageCard orgId={id} orgName={ctx.org.name} initial={{ enabled: ctx.org.public_page === true, slug: ctx.org.slug ?? null }} funds={(funds ?? []).map((f) => ({ id: f.id as string, name: f.name as string, isPublic: f.public_profile === true }))} />
    </div>
  );
}
