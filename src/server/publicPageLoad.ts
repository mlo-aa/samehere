// Shared by the pages, their metadata and the OG image: one cached-per-request way to load a public profile or fund. Server only.
import { cache } from "react";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { getSupabaseEnv } from "@/lib/supabase/env";
import { readerFor } from "@/server/http";
import type { PublicDb } from "./publicReport";
import { loadPublicFund, loadPublicProfile, type PublicFund, type PublicProfile } from "./publicPage";

export type PublicResult<T> = { kind: "ok"; data: T } | { kind: "missing" } | { kind: "unavailable" };
const tx = (chain: "solana" | "stellar", sig: string) => readerFor(chain).explorerUrl("tx", sig);

export const loadProfileBySlug = cache(async (slug: string): Promise<PublicResult<PublicProfile>> => {
  const admin = createSupabaseAdmin();
  if (!admin) return { kind: "unavailable" };
  const data = await loadPublicProfile(admin as unknown as PublicDb, slug, tx, getSupabaseEnv()?.url);
  return data ? { kind: "ok", data } : { kind: "missing" };
});

export const loadFundBySlug = cache(async (slug: string, fundId: string): Promise<PublicResult<PublicFund>> => {
  const admin = createSupabaseAdmin();
  if (!admin) return { kind: "unavailable" };
  const data = await loadPublicFund(admin as unknown as PublicDb, slug, fundId, tx, getSupabaseEnv()?.url);
  return data ? { kind: "ok", data } : { kind: "missing" };
});
