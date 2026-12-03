// Shared by the page, its metadata and its OG image: one cached-per-request way to load a public page. Server only.
import { cache } from "react";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { getSupabaseEnv } from "@/lib/supabase/env";
import { readerFor } from "@/server/http";
import type { PublicDb } from "./publicReport";
import { loadPublicPage, type PublicPageData } from "./publicPage";

export type PublicPageResult = { kind: "ok"; data: PublicPageData } | { kind: "missing" } | { kind: "unavailable" };

export const loadPublicPageBySlug = cache(async (slug: string): Promise<PublicPageResult> => {
  const admin = createSupabaseAdmin();
  if (!admin) return { kind: "unavailable" };
  const data = await loadPublicPage(admin as unknown as PublicDb, slug, (chain, sig) => readerFor(chain).explorerUrl("tx", sig), getSupabaseEnv()?.url);
  return data ? { kind: "ok", data } : { kind: "missing" };
});
