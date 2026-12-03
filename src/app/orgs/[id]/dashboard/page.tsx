import { Suspense } from "react";
import { notFound } from "next/navigation";
import { PageSkeleton } from "@/components/ui/Skeleton";
import { logoUrlOf } from "@/domain/orgProfile";
import { getLocale, getT } from "@/i18n/server";
import { getSupabaseEnv } from "@/lib/supabase/env";
import { getOrgContext } from "@/server/context";
import { HttpError, readerFor } from "@/server/http";
import { loadDashboard } from "@/server/opsData";
import DashboardView from "./DashboardView";

// Only these messages can be shown from the address bar (the export route sends exactly one of them).
const EXPORT_ERRORS = ["Choose a valid start and end date.", "The end date must be on or after the start date.", "The range can be at most one year.", "The start date is in the future."];

export default function DashboardPage(props: PageProps<"/orgs/[id]/dashboard">) {
  return <Suspense fallback={<PageSkeleton />}><Content params={props.params} searchParams={props.searchParams} /></Suspense>;
}

async function Content({ params, searchParams }: { params: PageProps<"/orgs/[id]/dashboard">["params"]; searchParams: PageProps<"/orgs/[id]/dashboard">["searchParams"] }) {
  const { id } = await params;
  const t = await getT();
  const locale = await getLocale();
  let ctx;
  try { ctx = await getOrgContext(id); } catch (e) { if (e instanceof HttpError) notFound(); throw e; }
  if (ctx.member.role !== "admin") return <div className="page"><p className="notice">{t("The finance dashboard is for administrators.")}</p></div>;
  const exportError = (await searchParams).exportError;
  const now = new Date();
  const data = await loadDashboard(ctx, readerFor(ctx.org.chain), now);
  return <DashboardView locale={locale} orgId={id} org={{ name: ctx.org.name, chain: ctx.org.chain, code: ctx.org.asset.code, decimals: ctx.org.asset.decimals, logoUrl: logoUrlOf(getSupabaseEnv()?.url, ctx.org.logo_path), description: ctx.org.description ?? null }} data={data} now={now} t={t} exportError={typeof exportError === "string" && EXPORT_ERRORS.includes(exportError) ? t(exportError) : null} />;
}
