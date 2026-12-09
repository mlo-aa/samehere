import "server-only";
import type { User } from "@supabase/supabase-js";
import { connection } from "next/server";
import { isMetricsUser, parseAllowedEmails } from "@/domain/metricsAccess";
import { createSupabaseServer } from "@/lib/supabase/server";

/** The signed-in person if (and only if) they are on the allow-list. Everything else, including a missing configuration, is null: callers answer 404. */
export async function getMetricsViewer(): Promise<User | null> {
  await connection(); // always decided per request: never at build time, where the allow-list is empty and a 404 would be baked in
  const allowed = parseAllowedEmails(process.env.METRICS_ALLOWED_EMAILS);
  if (allowed.size === 0) return null;
  const supabase = await createSupabaseServer();
  if (!supabase) return null;
  const { data: { user } } = await supabase.auth.getUser();
  return isMetricsUser(user, allowed) ? user : null;
}
