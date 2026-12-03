import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getReportSummarizer, summaryFor } from "@/ai/reportSummarizer";
import ReportView from "@/components/ReportView";
import { describeReport } from "@/domain/reportText";
import { getOrgContext } from "@/server/context";
import { HttpError, readerFor } from "@/server/http";
import { loadPublicReport, publicFigures, supabasePublicSource, type PublicDb } from "@/server/publicReport";
import PublicToggle from "./PublicToggle";
import { getLocale, getT } from "@/i18n/server";
import { PageSkeleton } from "@/components/ui/Skeleton";

export default function FundReportPage(props: PageProps<"/orgs/[id]/funds/[fundId]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={props.params} />
    </Suspense>
  );
}

async function Content({ params }: { params: PageProps<"/orgs/[id]/funds/[fundId]">["params"] }) {
  const { id, fundId } = await params;
  const t = await getT();
  const locale = await getLocale();
  let ctx;
  try { ctx = await getOrgContext(id); } catch (e) { if (e instanceof HttpError) notFound(); throw e; }
  const { supabase, member, org } = ctx;
  // Admins and readers can read every request of the organization, so only they get a complete report.
  if (member.role !== "admin" && member.role !== "lector") {
    return <div className="page"><p className="notice">{t("Fund reports are shown to administrators and readers.")}</p></div>;
  }
  const { data: fund } = await supabase.from("funds").select("id, public_report").eq("id", fundId).eq("org_id", id).maybeSingle();
  if (!fund) notFound();
  const reader = readerFor(org.chain);
  // This source runs under the member's own session (RLS); the public flag is ignored because members may see it either way.
  const report = await loadPublicReport(supabasePublicSource(supabase as unknown as PublicDb), fundId, (s) => reader.explorerUrl("tx", s), { ignorePublicFlag: true });
  if (!report) notFound();
  const summary = await summaryFor(publicFigures(report), getReportSummarizer(), (f) => describeReport(f, t));
  return (
    <>
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-3 px-6 pt-6">
        <Link href={`/orgs/${id}/incomes`} className="back-link">{t("Back to funds")}</Link>
        <p className="page-help">{t("The report is built from the books: what came in, what was paid and what is free. Turn it public to share a read-only link with the community.")}</p>
        <PublicToggle orgId={id} fundId={fundId} initial={fund.public_report} isAdmin={member.role === "admin"} />
      </div>
      <ReportView report={report} summary={summary} locale={locale} />
    </>
  );
}
