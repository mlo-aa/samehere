import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getReportSummarizer, summaryFor } from "@/ai/reportSummarizer";
import ReportView from "@/components/ReportView";
import { PageSkeleton } from "@/components/ui/Skeleton";
import { describeReport } from "@/domain/reportText";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { readerFor } from "@/server/http";
import { getLocale, getT } from "@/i18n/server";
import { loadPublicReport, publicFigures, supabasePublicSource, type PublicDb } from "@/server/publicReport";

// Public, read-only. No account needed. Not indexed by search engines: it is shared by link.
export const metadata: Metadata = { title: "Fund report", robots: { index: false, follow: false } };

export default function PublicReportPage(props: PageProps<"/r/[fundId]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={props.params} />
    </Suspense>
  );
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function Content({ params }: { params: PageProps<"/r/[fundId]">["params"] }) {
  const { fundId } = await params;
  const t = await getT();
  const locale = await getLocale();
  if (!UUID.test(fundId)) notFound();
  const admin = createSupabaseAdmin();
  if (!admin) return <div className="page"><p className="notice">{t("This report is not available right now.")}</p></div>;
  // Which chain the fund's organization lives on (only used to build the explorer links).
  const { data: chainRow } = await admin.from("funds").select("organizations(chain)").eq("id", fundId).maybeSingle();
  const chain = ((chainRow?.organizations as unknown as { chain?: string } | null)?.chain === "stellar" ? "stellar" : "solana") as "solana" | "stellar";
  const reader = readerFor(chain);
  // A private fund and a fund that does not exist give the same 404.
  const report = await loadPublicReport(supabasePublicSource(admin as unknown as PublicDb), fundId, (s) => reader.explorerUrl("tx", s));
  if (!report) notFound();
  const summary = await summaryFor(publicFigures(report), getReportSummarizer(), (f) => describeReport(f, t));
  return <ReportView report={report} summary={summary} locale={locale} />;
}
