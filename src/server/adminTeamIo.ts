// Database and chain reads shared by the admin-team routes. Server only.
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ChainReader } from "@/chain/port";
import { ChainUnavailableError } from "./auth";
import type { ChainTeamState, InviteRow } from "./adminTeam";

export const INVITE_COLUMNS = "id, email, wallet, wallet_linked_at, added_on_chain_at, accepted_at, expires_at, replaces_wallet";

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

/** The verified wallet of a confirmed email, or null while that person has not opened their wallet yet. */
export async function walletForEmail(admin: SupabaseClient, email: string): Promise<string | null> {
  const { data, error } = await admin.rpc("wallet_for_email", { _email: email });
  if (error) throw new Error("Could not read the wallet of that person");
  return typeof data === "string" && data ? data : null;
}

/** The contract version of a treasury: 1 (first contract) when the reader cannot tell. Never throws. */
export async function treasuryVersion(reader: ChainReader, multisigRef: string): Promise<number> {
  try { return reader.getTeamControl ? (await reader.getTeamControl(multisigRef)).version : 1; } catch { return 1; }
}

/** The verified wallet linked to a samehere account, or null. Used to know which admin is asking. */
export async function walletOfUser(admin: SupabaseClient, userId: string): Promise<string | null> {
  const { data } = await admin.from("user_wallets").select("wallet").eq("user_id", userId).maybeSingle();
  return (data?.wallet as string | undefined) ?? null;
}
