// Database and chain reads shared by the admin-team routes. Server only.
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ChainReader } from "@/chain/port";
import { ChainUnavailableError } from "./auth";
import type { ChainTeamState, InviteRow } from "./adminTeam";
import { getPollarDirectory, type PollarDirectory } from "./pollar";

export const INVITE_COLUMNS = "id, email, wallet, wallet_linked_at, added_on_chain_at";

export async function readChainTeam(reader: ChainReader, multisigRef: string): Promise<ChainTeamState> {
  try {
    const cfg = await reader.getTreasuryConfig(multisigRef);
    return { members: cfg.members, threshold: cfg.threshold };
  } catch {
    throw new ChainUnavailableError();
  }
}

export async function loadInvites(admin: SupabaseClient, orgId: string): Promise<InviteRow[]> {
  const { data, error } = await admin.from("admin_invites").select(INVITE_COLUMNS).eq("org_id", orgId).order("created_at");
  if (error) throw new Error("Could not read the admin invitations");
  return (data ?? []) as InviteRow[];
}

export const pollarFor = (reader: ChainReader): PollarDirectory | null => getPollarDirectory((a) => reader.validateAddress(a));
