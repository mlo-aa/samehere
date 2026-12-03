// Rate limit shared by every server instance (table rate_limits + function take_rate_limit, migration 0007). Service role only.
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/** "error" means the database could not be asked: callers must refuse (fail closed) instead of running unlimited. */
export async function takeRateLimit(db: SupabaseClient, key: string, max: number, windowSeconds: number): Promise<"ok" | "limited" | "error"> {
  const { data, error } = await db.rpc("take_rate_limit", { _key: key.slice(0, 200), _max: max, _window_seconds: windowSeconds });
  if (error || typeof data !== "boolean") return "error";
  return data ? "ok" : "limited";
}
