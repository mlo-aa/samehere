// What admins do to the public profile: mark a fund public, set its assigned amount, add or remove photos, write the impact metrics.
// Admins only: checked here AND by row level security (funds_admin_update, fund_photos_*, fund_metrics_*, storage fund_photos_*).
import "server-only";
import { checkBudget, checkCaption, checkMetrics, PHOTOS_MAX } from "@/domain/publicProfile";
import type { OrgContext } from "./context";
import { HttpError } from "./http";
import { processPhoto } from "./photoImage";

const BUCKET = "fund-photos";
const assertAdmin = (ctx: OrgContext) => { if (ctx.member.role !== "admin") throw new HttpError(403, "Only administrators can edit the public profile."); };

async function assertFund(ctx: OrgContext, fundId: string) {
  const { data } = await ctx.supabase.from("funds").select("id").eq("id", fundId).eq("org_id", ctx.org.id).maybeSingle();
  if (!data) throw new HttpError(404, "Fund not found");
}

export async function setFundPublic(ctx: OrgContext, fundId: string, input: { publicProfile?: unknown; budget?: unknown }): Promise<{ publicProfile?: boolean; budgetUnits?: string | null }> {
  assertAdmin(ctx);
  const patch: Record<string, unknown> = {};
  if (input.publicProfile !== undefined) {
    if (typeof input.publicProfile !== "boolean") throw new HttpError(400, "Invalid request");
    patch.public_profile = input.publicProfile;
  }
  if (input.budget !== undefined) {
    const b = checkBudget(input.budget, ctx.org.asset.decimals);
    if (!b.ok) throw new HttpError(400, b.error);
    patch.budget_units = b.units;
  }
  if (Object.keys(patch).length === 0) throw new HttpError(400, "Invalid request");
  const { data, error } = await ctx.supabase.from("funds").update(patch).eq("id", fundId).eq("org_id", ctx.org.id).select("public_profile, budget_units");
  if (error || !data || data.length === 0) throw new HttpError(error ? 400 : 404, "Could not save the public profile. Try again.");
  return { publicProfile: data[0].public_profile as boolean, budgetUnits: (data[0].budget_units as string | null) ?? null };
}

export async function addPhoto(ctx: OrgContext, fundId: string, bytes: Uint8Array, rawCaption: unknown): Promise<{ id: string; path: string }> {
  assertAdmin(ctx);
  await assertFund(ctx, fundId);
  const cap = checkCaption(rawCaption);
  if (!cap.ok) throw new HttpError(400, cap.error);
  const { count } = await ctx.supabase.from("fund_photos").select("id", { count: "exact", head: true }).eq("fund_id", fundId);
  if ((count ?? 0) >= PHOTOS_MAX) throw new HttpError(400, "A fund can have at most 12 photos.");
  const { webp, hash } = await processPhoto(bytes);
  const path = `${ctx.org.id}/${fundId}/photo-${hash}.webp`;
  const store = ctx.supabase.storage.from(BUCKET);
  const up = await store.upload(path, webp, { contentType: "image/webp", upsert: false });
  if (up.error && !/exists|duplicate/i.test(up.error.message)) throw new HttpError(400, "Could not save the photo. Try again.");
  const { data, error } = await ctx.supabase.from("fund_photos").insert({ org_id: ctx.org.id, fund_id: fundId, path, caption: cap.caption }).select("id").single();
  if (error || !data) { if (!up.error) await store.remove([path]); throw new HttpError(400, "Could not save the photo. Try again."); }
  return { id: data.id as string, path };
}

export async function removePhoto(ctx: OrgContext, fundId: string, photoId: string): Promise<void> {
  assertAdmin(ctx);
  const { data: row } = await ctx.supabase.from("fund_photos").select("path").eq("id", photoId).eq("fund_id", fundId).eq("org_id", ctx.org.id).maybeSingle();
  if (!row) throw new HttpError(404, "Photo not found");
  const { data, error } = await ctx.supabase.from("fund_photos").delete().eq("id", photoId).select("id");
  if (error || !data || data.length === 0) throw new HttpError(400, "Could not remove the photo. Try again.");
  await ctx.supabase.storage.from(BUCKET).remove([row.path as string]); // best effort: the file is no longer referenced
}

export async function saveMetrics(ctx: OrgContext, fundId: string, raw: unknown): Promise<{ metrics: { value: string; label: string }[] }> {
  assertAdmin(ctx);
  await assertFund(ctx, fundId);
  const checked = checkMetrics(raw);
  if (!checked.ok) throw new HttpError(400, checked.error);
  const table = ctx.supabase.from("fund_metrics");
  const { data: old } = await table.select("position, value, label").eq("fund_id", fundId);
  const del = await ctx.supabase.from("fund_metrics").delete().eq("fund_id", fundId).select("id");
  if (del.error) throw new HttpError(400, "Could not save the metrics. Try again.");
  const rows = checked.metrics.map((m, position) => ({ org_id: ctx.org.id, fund_id: fundId, position, ...m }));
  if (rows.length) {
    const ins = await ctx.supabase.from("fund_metrics").insert(rows);
    if (ins.error) {
      if (old?.length) await ctx.supabase.from("fund_metrics").insert(old.map((o) => ({ org_id: ctx.org.id, fund_id: fundId, ...o })));
      throw new HttpError(400, "Could not save the metrics. Try again.");
    }
  }
  return { metrics: checked.metrics };
}
