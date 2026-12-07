import "server-only";
import { cache } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseAdmin } from "@/lib/supabase/admin";

/**
 * Finishes admin invitations that were left half done: the wallet is on the shared account (added_on_chain_at) but the person has no members row,
 * so they are an admin on chain and cannot see the organization. Idempotent and quiet: a failure here must never break the page.
 * Returns how many organizations were completed.
 */
export async function reconcileAdminInvites(admin: Pick<SupabaseClient, "rpc"> | null, userId: string): Promise<number> {
  if (!admin) return 0;
  try {
    const { data, error } = await admin.rpc("reconcile_admin_invites", { _user: userId });
    return error || typeof data !== "number" ? 0 : data;
  } catch { return 0; }
}

/** At most one reconciliation per request, however many server components ask (the page and the header both do). */
export const reconcileForRequest = cache((userId: string) => reconcileAdminInvites(createSupabaseAdmin(), userId));
