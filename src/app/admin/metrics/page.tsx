import { Suspense } from "react";
import { notFound } from "next/navigation";
import { DEFAULT_SOROBAN_RPC } from "@/chain/stellar";
import { PageSkeleton } from "@/components/ui/Skeleton";
import { parseRange } from "@/domain/metrics";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { getMetricsViewer } from "@/server/metricsAccess";
import { loadMetrics } from "@/server/metricsData";
import MetricsView from "./MetricsView";

export default function MetricsPage(props: PageProps<"/admin/metrics">) {
  return <Suspense fallback={<PageSkeleton />}><Content searchParams={props.searchParams} /></Suspense>;
}

async function Content({ searchParams }: { searchParams: PageProps<"/admin/metrics">["searchParams"] }) {
  // The proxy already answers 404 to everyone else; this repeats the check next to the data (a layout is not re-run on every navigation).
  if (!(await getMetricsViewer())) notFound();
  const db = createSupabaseAdmin();
  if (!db) return <div className="page"><p className="notice notice-warn">The server has no service-role key, so the metrics cannot be read.</p></div>;
  const q = await searchParams;
  const range = parseRange(typeof q.range === "string" ? q.range : undefined);
  const includeTests = q.tests === "1";
  const metrics = await loadMetrics(range, includeTests, { db, rpcUrl: process.env.NEXT_PUBLIC_STELLAR_RPC_URL || DEFAULT_SOROBAN_RPC, v2Hash: process.env.NEXT_PUBLIC_STELLAR_TREASURY_WASM_HASH });
  return <MetricsView m={metrics} />;
}
