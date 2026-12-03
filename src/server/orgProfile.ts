// Edits of an organization's optional profile (name, description, logo). Admins only: checked here AND by row level security
// (organizations_update / org_logos_* use is_admin), so a bug in this file cannot widen who may do it.
import "server-only";
import { checkProfile } from "@/domain/orgProfile";
import { checkLinks } from "@/domain/publicProfile";
import type { OrgContext } from "./context";
import { HttpError } from "./http";
import { processLogo } from "./logoImage";
import { slugFor } from "./publicPage";

const BUCKET = "org-logos";

function assertAdmin(ctx: OrgContext) {
  if (ctx.member.role !== "admin") throw new HttpError(403, "Only administrators can edit the community profile.");
}

export async function saveProfile(ctx: OrgContext, input: { name?: unknown; description?: unknown; links?: unknown }): Promise<{ name: string; description: string | null; links?: { url: string }[] }> {
  assertAdmin(ctx);
  const checked = checkProfile(input);
  if (!checked.ok) throw new HttpError(400, checked.error);
  const links = input.links === undefined ? null : checkLinks(input.links); // links are optional in the request: older clients do not send them
  if (links && !links.ok) throw new HttpError(400, links.error);
  const patch = { name: checked.name, description: checked.description, ...(links ? { links: links.links } : {}) };
  const { data, error } = await ctx.supabase.from("organizations").update(patch).eq("id", ctx.org.id).select("id");
  if (error || !data || data.length === 0) throw new HttpError(error ? 400 : 403, "Could not save the profile. Try again.");
  return { name: checked.name, description: checked.description, ...(links ? { links: links.links } : {}) };
}

export async function saveLogo(ctx: OrgContext, bytes: Uint8Array): Promise<{ logoPath: string }> {
  assertAdmin(ctx);
  const { png, hash } = await processLogo(bytes);
  const path = `${ctx.org.id}/logo-${hash}.png`; // the hash in the name: a new logo is a new URL, so caches never show the old one
  const store = ctx.supabase.storage.from(BUCKET);
  const up = await store.upload(path, png, { contentType: "image/png", upsert: false });
  if (up.error && !/exists|duplicate/i.test(up.error.message)) throw new HttpError(400, "Could not save the logo. Try again.");
  const { data, error } = await ctx.supabase.from("organizations").update({ logo_path: path }).eq("id", ctx.org.id).select("id");
  if (error || !data || data.length === 0) {
    if (ctx.org.logo_path !== path) await store.remove([path]);
    throw new HttpError(error ? 400 : 403, "Could not save the logo. Try again.");
  }
  if (ctx.org.logo_path && ctx.org.logo_path !== path) await store.remove([ctx.org.logo_path]); // best effort: the old file is no longer referenced
  return { logoPath: path };
}

export async function removeLogo(ctx: OrgContext): Promise<void> {
  assertAdmin(ctx);
  const old = ctx.org.logo_path;
  const { data, error } = await ctx.supabase.from("organizations").update({ logo_path: null }).eq("id", ctx.org.id).select("id");
  if (error || !data || data.length === 0) throw new HttpError(error ? 400 : 403, "Could not remove the logo. Try again.");
  if (old) await ctx.supabase.storage.from(BUCKET).remove([old]);
}

/** Turns the public transparency page (/c/<slug>) on or off. The slug is made once and kept, so a shared link survives turning it off and on. */
export async function savePublicPage(ctx: OrgContext, enabled: boolean): Promise<{ enabled: boolean; slug: string | null }> {
  assertAdmin(ctx);
  const slug = ctx.org.slug ?? null;
  for (let attempt = 0; attempt < 5; attempt++) {
    const patch = enabled ? { public_page: true, ...(slug ? {} : { slug: slugFor(ctx.org.name) }) } : { public_page: false };
    const { data, error } = await ctx.supabase.from("organizations").update(patch).eq("id", ctx.org.id).select("slug, public_page");
    if (error?.code === "23505") continue; // that slug is taken: draw another
    if (error || !data || data.length === 0) throw new HttpError(error ? 400 : 403, "Could not save the public page setting. Try again.");
    return { enabled: data[0].public_page === true, slug: (data[0].slug as string | null) ?? null };
  }
  throw new HttpError(409, "Could not create a link. Try again.");
}
