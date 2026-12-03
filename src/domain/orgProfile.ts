// The optional profile of a community: a short description and a logo. Pure TS.
export const DESCRIPTION_MAX = 280;
export const NAME_MAX = 80;
export const LOGO_MAX_BYTES = 1_048_576; // 1 MB, as uploaded
export const LOGO_SIZE = 512;            // the stored logo is a square of this many pixels

/** Trims, turns any run of whitespace or control characters into one space, and drops the empty result to null. */
export function normalizeDescription(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const s = raw.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
  return s === "" ? null : s;
}

export type ProfileCheck = { ok: true; name: string; description: string | null } | { ok: false; error: string };

/** The name is required (it is the community's name); the description is optional and at most 280 characters. */
export function checkProfile(input: { name?: unknown; description?: unknown }): ProfileCheck {
  const name = typeof input.name === "string" ? input.name.replace(/\s+/g, " ").trim() : "";
  if (!name) return { ok: false, error: "Add a name for your community." };
  if (name.length > NAME_MAX) return { ok: false, error: "The name can have at most 80 characters." };
  const description = normalizeDescription(input.description);
  if (description && description.length > DESCRIPTION_MAX) return { ok: false, error: "The description can have at most 280 characters." };
  return { ok: true, name, description };
}

/** "Orbit Community" -> "OC", "samehere" -> "S", "  " -> "?". Up to two letters from the first two words. */
export function initialsOf(name: string): string {
  const words = name.normalize("NFKD").replace(/[^\p{L}\p{N}\s]/gu, "").trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  const first = Array.from(words[0])[0] ?? "";
  const second = words.length > 1 ? Array.from(words[1])[0] ?? "" : "";
  return (first + second).toUpperCase();
}

/** Public URL of a logo in the `org-logos` bucket, or null when there is no logo (or no Supabase URL to build it from). */
export function logoUrlOf(supabaseUrl: string | undefined | null, logoPath: string | null | undefined): string | null {
  if (!supabaseUrl || !logoPath) return null;
  return `${supabaseUrl.replace(/\/+$/, "")}/storage/v1/object/public/org-logos/${logoPath.split("/").map(encodeURIComponent).join("/")}`;
}
