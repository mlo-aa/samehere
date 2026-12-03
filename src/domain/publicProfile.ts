// Rules for what a community writes on its public profile: links, impact metrics, photo captions, a fund's assigned amount. Pure TS.
import { parseDecimalToUnits } from "./money";

export const LINKS_MAX = 5;
export const METRICS_MAX = 6;
export const METRIC_VALUE_MAX = 24;
export const METRIC_LABEL_MAX = 60;
export const CAPTION_MAX = 140;
export const PHOTOS_MAX = 12;               // per fund
export const PHOTO_MAX_BYTES = 5_242_880;   // 5 MB, as uploaded
export const PHOTO_MAX_SIDE = 1600;         // the stored photo fits in a square of this many pixels

const clean = (s: string) => s.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();

export type LinksCheck = { ok: true; links: { url: string }[] } | { ok: false; error: string };

/** One link per entry: web or social. https only (a bare "example.org" gets https://), no credentials, at most 5, no repeats. */
export function checkLinks(raw: unknown): LinksCheck {
  const list = Array.isArray(raw) ? raw : raw == null || raw === "" ? [] : null;
  if (!list) return { ok: false, error: "The links are not valid." };
  const out: string[] = [];
  for (const item of list) {
    if (typeof item !== "string") return { ok: false, error: "The links are not valid." };
    const text = clean(item);
    if (!text) continue;
    let url: URL;
    try { url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`); } catch { return { ok: false, error: "A link is not a valid web address." }; }
    if (url.protocol !== "https:" && url.protocol !== "http:") return { ok: false, error: "A link is not a valid web address." };
    if (url.username || url.password || !url.hostname.includes(".")) return { ok: false, error: "A link is not a valid web address." };
    url.protocol = "https:";
    const href = url.toString().replace(/\/$/, "");
    if (href.length > 200) return { ok: false, error: "A link is too long." };
    if (!out.includes(href)) out.push(href);
  }
  if (out.length > LINKS_MAX) return { ok: false, error: "Add at most 5 links." };
  return { ok: true, links: out.map((url) => ({ url })) };
}

const NETWORKS: [RegExp, string][] = [[/(^|\.)instagram\.com$/, "Instagram"], [/(^|\.)(x|twitter)\.com$/, "X"], [/(^|\.)facebook\.com$/, "Facebook"], [/(^|\.)linkedin\.com$/, "LinkedIn"], [/(^|\.)tiktok\.com$/, "TikTok"], [/(^|\.)youtube\.com$|^youtu\.be$/, "YouTube"], [/(^|\.)github\.com$/, "GitHub"], [/^t\.me$/, "Telegram"], [/^wa\.me$/, "WhatsApp"]];
/** The text of a link: the network's name for the known ones, the bare host otherwise. */
export function linkLabel(url: string): string {
  try { const h = new URL(url).hostname.replace(/^www\./, ""); return NETWORKS.find(([re]) => re.test(h))?.[1] ?? h; } catch { return url; }
}

export type MetricsCheck = { ok: true; metrics: { value: string; label: string }[] } | { ok: false; error: string };

/** {value, label} pairs ("120", "people came"). Empty rows are dropped; at most 6. */
export function checkMetrics(raw: unknown): MetricsCheck {
  if (!Array.isArray(raw)) return { ok: false, error: "The metrics are not valid." };
  const out: { value: string; label: string }[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") return { ok: false, error: "The metrics are not valid." };
    const value = typeof (item as { value?: unknown }).value === "string" ? clean((item as { value: string }).value) : "";
    const label = typeof (item as { label?: unknown }).label === "string" ? clean((item as { label: string }).label) : "";
    if (!value && !label) continue;
    if (!value || !label) return { ok: false, error: "Each metric needs a value and a label." };
    if (value.length > METRIC_VALUE_MAX) return { ok: false, error: "A metric value can have at most 24 characters." };
    if (label.length > METRIC_LABEL_MAX) return { ok: false, error: "A metric label can have at most 60 characters." };
    out.push({ value, label });
  }
  if (out.length > METRICS_MAX) return { ok: false, error: "Add at most 6 metrics." };
  return { ok: true, metrics: out };
}

/** A photo caption: optional, at most 140 characters. */
export function checkCaption(raw: unknown): { ok: true; caption: string | null } | { ok: false; error: string } {
  const s = typeof raw === "string" ? clean(raw) : "";
  if (s.length > CAPTION_MAX) return { ok: false, error: "The caption can have at most 140 characters." };
  return { ok: true, caption: s || null };
}

/** The amount assigned to a fund, typed in USDC ("1500.50"), as base units; empty clears it. */
export function checkBudget(raw: unknown, decimals: number): { ok: true; units: string | null } | { ok: false; error: string } {
  if (raw == null || (typeof raw === "string" && raw.trim() === "")) return { ok: true, units: null };
  if (typeof raw !== "string") return { ok: false, error: "Enter a valid amount." };
  try {
    const units = parseDecimalToUnits(raw.trim().replace(",", "."), decimals);
    if (units <= 0n) return { ok: false, error: "Enter a valid amount." };
    return { ok: true, units: units.toString() };
  } catch { return { ok: false, error: "Enter a valid amount." }; }
}

/** Public URL of a photo in the `fund-photos` bucket. */
export function photoUrlOf(supabaseUrl: string | undefined | null, path: string | null | undefined): string | null {
  if (!supabaseUrl || !path) return null;
  return `${supabaseUrl.replace(/\/+$/, "")}/storage/v1/object/public/fund-photos/${path.split("/").map(encodeURIComponent).join("/")}`;
}
