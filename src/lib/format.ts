/**
 * A timestamp that renders the same on the server and in the browser (so hydration never differs): fixed locale and time zone,
 * labelled "UTC". Use it in anything that is rendered on the server AND hydrated in the client.
 */
const UTC_FORMAT = new Intl.DateTimeFormat("en-US", { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "UTC" });
export function formatUtc(iso: string | number | Date): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "unknown time" : `${UTC_FORMAT.format(d)} UTC`;
}
