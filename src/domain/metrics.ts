// Pure helpers for the private metrics page: ranges, weekly buckets and CSV. No chain, database or framework imports.

export type MetricsRange = "7d" | "30d" | "all";
export const RANGES: readonly MetricsRange[] = ["7d", "30d", "all"];
export const parseRange = (v: unknown): MetricsRange => (v === "7d" || v === "30d" || v === "all" ? v : "30d");

const DAY = 86_400_000;

/** The start of the range (inclusive), or null for "all". */
export function rangeStart(range: MetricsRange, now: Date): Date | null {
  if (range === "all") return null;
  return new Date(now.getTime() - (range === "7d" ? 7 : 30) * DAY);
}

/** True when the timestamp falls in the range. A missing or unreadable date never counts (it is not "now"). */
export function inRange(iso: string | null | undefined, start: Date | null, now: Date): boolean {
  if (!iso) return false;
  const t = Date.parse(iso);
  if (Number.isNaN(t) || t > now.getTime()) return false;
  return start === null || t >= start.getTime();
}

/** Monday 00:00 UTC of the week that holds `t`. */
export function weekStartUtc(t: number): number {
  const d = new Date(t);
  const day = (d.getUTCDay() + 6) % 7; // Monday = 0
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day);
}

export interface WeekPoint { week: string; added: number; total: number }

/**
 * Growth by week: how many were added each week and the running total, for the last `weeks` weeks (the current one included).
 * Items older than the first week are counted in the starting total, so the line always ends at the real total.
 */
export function weeklyGrowth(dates: readonly (string | null | undefined)[], now: Date, weeks: number): WeekPoint[] {
  const times = dates.map((d) => (d ? Date.parse(d) : NaN)).filter((t) => !Number.isNaN(t) && t <= now.getTime());
  const last = weekStartUtc(now.getTime());
  const first = last - (weeks - 1) * 7 * DAY;
  let total = times.filter((t) => t < first).length;
  const out: WeekPoint[] = [];
  for (let i = 0; i < weeks; i++) {
    const from = first + i * 7 * DAY;
    const added = times.filter((t) => t >= from && t < from + 7 * DAY).length;
    total += added;
    out.push({ week: new Date(from).toISOString().slice(0, 10), added, total });
  }
  return out;
}

/** How many weeks the growth chart shows: the range, but never fewer than 4 and never more than 26 ("all" starts at the first record). */
export function chartWeeks(range: MetricsRange, firstRecord: string | null | undefined, now: Date): number {
  if (range === "7d") return 4;
  if (range === "30d") return 8;
  const t = firstRecord ? Date.parse(firstRecord) : NaN;
  if (Number.isNaN(t)) return 8;
  const w = Math.floor((weekStartUtc(now.getTime()) - weekStartUtc(t)) / (7 * DAY)) + 1;
  return Math.min(26, Math.max(4, w));
}

export const sumUnits = (values: readonly string[]): bigint => values.reduce((a, v) => (/^[0-9]+$/.test(v) ? a + BigInt(v) : a), 0n);

/** One CSV cell. Quotes when needed and defuses spreadsheet formulas ("=", "+", "-", "@") that come from user-typed text such as an organization name. */
export function csvCell(v: string | number | null | undefined): string {
  let s = v === null || v === undefined ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s) && !/^-?[0-9]+(\.[0-9]+)?$/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export const toCsv = (rows: readonly (readonly (string | number | null | undefined)[])[]): string => rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
