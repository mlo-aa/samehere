// A written summary of a fund report. The AI only ever sees figures that were ALREADY computed by the pure report
// function (never raw records, names or concepts), and its text is accepted only if it adds no number of its own.
import { fmt, type SummaryFigures } from "@/domain/reportText";
import { formatUnits } from "@/domain/money";

export type SummaryResult = { status: "ok"; text: string } | { status: "unavailable"; reason: string } | { status: "error"; reason: string };
export interface ReportSummarizer { summarize(figures: SummaryFigures): Promise<SummaryResult> }

/** Until a provider is configured the app uses the deterministic summary instead, without the AI label. */
export class UnavailableSummarizer implements ReportSummarizer {
  async summarize(): Promise<SummaryResult> { return { status: "unavailable", reason: "No AI provider is configured" }; }
}
export const getReportSummarizer = (): ReportSummarizer => new UnavailableSummarizer();

const NUMBER = /\d[\d,]*(?:\.\d+)?/g;
/** Every number the text is allowed to mention: the figures, in the formats a writer would use, plus plain counts. */
function allowedNumbers(f: SummaryFigures): Set<string> {
  const out = new Set<string>([String(f.paymentCount), String(f.categories.length)]);
  const add = (u: string) => {
    const signed = formatUnits(u, f.decimals);
    const full = signed.startsWith("-") ? signed.slice(1) : signed; // a text says "overspent by 2000", without the sign
    out.add(signed);
    out.add(full);
    const [whole, frac = ""] = full.split(".");
    out.add(whole.replace(/\B(?=(\d{3})+(?!\d))/g, ","));
    if (frac) out.add(`${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${frac}`);
    if (frac.length > 2) out.add(`${whole}.${frac.slice(0, 2)}`);
    if (!frac) out.add(`${whole}.00`);
  };
  [f.incomeUnits, f.paidUnits, f.pendingUnits, f.balanceUnits, f.freeUnits].forEach(add);
  f.categories.forEach((c) => { add(c.paidUnits); add(c.pendingUnits); });
  return out;
}

export type GuardResult = { ok: true } | { ok: false; reason: string };
/** Rejects a summary that invents numbers, contains links or markup, or is not a short plain paragraph. */
export function guardSummary(text: string, f: SummaryFigures): GuardResult {
  const t = text.trim();
  if (t.length < 20 || t.length > 700) return { ok: false, reason: "length out of range" };
  if (/https?:\/\/|www\.|\]\(|<\/?[a-z]|```/i.test(t)) return { ok: false, reason: "contains links or markup" };
  const allowed = allowedNumbers(f);
  for (const m of t.match(NUMBER) ?? []) {
    const n = m.replace(/[.,]$/, "");
    if (!allowed.has(n) && !allowed.has(n.replace(/,/g, ""))) return { ok: false, reason: `mentions a number that is not in the figures: ${n}` };
  }
  return { ok: true };
}

/** What the page shows: the AI text when it exists AND passes the guard (labelled), otherwise the deterministic one (not labelled). */
export async function summaryFor(figures: SummaryFigures, summarizer: ReportSummarizer, fallback: (f: SummaryFigures) => string): Promise<{ text: string; ai: boolean }> {
  const r = await summarizer.summarize(figures).catch((): SummaryResult => ({ status: "error", reason: "provider failed" }));
  if (r.status === "ok" && guardSummary(r.text, figures).ok) return { text: r.text.trim(), ai: true };
  return { text: fallback(figures), ai: false };
}
export { fmt };
