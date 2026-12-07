import { parseRange } from "@/domain/metrics";
import { DEFAULT_SOROBAN_RPC } from "@/chain/stellar";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { getMetricsViewer } from "@/server/metricsAccess";
import { loadMetrics } from "@/server/metricsData";
import { metricsCsv } from "@/server/metricsCsv";

const notFound = () => new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });

// CSV of the metrics. Same rule as the page: anyone who is not on the allow-list gets a 404, as if the route did not exist.
export async function GET(request: Request) {
  if (!(await getMetricsViewer())) return notFound();
  const db = createSupabaseAdmin();
  if (!db) return new Response("Server is not configured", { status: 503, headers: { "Cache-Control": "no-store" } });
  const q = new URL(request.url).searchParams;
  const range = parseRange(q.get("range"));
  const metrics = await loadMetrics(range, q.get("tests") === "1", { db, rpcUrl: process.env.NEXT_PUBLIC_STELLAR_RPC_URL || DEFAULT_SOROBAN_RPC, v2Hash: process.env.NEXT_PUBLIC_STELLAR_TREASURY_WASM_HASH });
  const day = metrics.generatedAt.slice(0, 10);
  return new Response(metricsCsv(metrics), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="samehere-metrics-${range}-${day}.csv"`, "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
  });
}
