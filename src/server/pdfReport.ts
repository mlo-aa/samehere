// The PDF of the exportable report. pdf-lib, no fonts to ship: the standard Helvetica covers Latin-1 (Spanish accents included);
// anything else is replaced by "?" instead of failing the export. Links are real PDF link annotations.
import { PDFDocument, PDFString, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { formatUnits } from "@/domain/money";
import { initialsOf } from "@/domain/orgProfile";
import { totalsOf, type ExportHeader, type ExportLabels, type ExportRow } from "@/domain/exportReport";

const W = 842, H = 595, M = 36;                       // A4 landscape, points
const COLS = [ // x offsets and widths
  { k: "date", w: 58 }, { k: "requester", w: 100 }, { k: "category", w: 70 }, { k: "description", w: 230 }, { k: "amount", w: 82 }, { k: "status", w: 100 }, { k: "receipt", w: 52 }, { k: "tx", w: 52 },
] as const;
const INK = rgb(0.063, 0.067, 0.086), MUTED = rgb(0.357, 0.369, 0.412), OCEAN = rgb(0.07, 0.34, 0.65), STONE = rgb(0.894, 0.894, 0.871);

/** Latin-1 only, single line. */
export const pdfSafe = (s: string): string => Array.from(s.replace(/[\r\n\t]+/g, " ")).map((c) => (c.charCodeAt(0) >= 32 && c.charCodeAt(0) <= 255 ? c : "?")).join("");
function fit(font: PDFFont, text: string, size: number, width: number): string {
  let s = pdfSafe(text);
  if (font.widthOfTextAtSize(s, size) <= width) return s;
  while (s.length > 1 && font.widthOfTextAtSize(`${s}…`.replace("…", "..."), size) > width) s = s.slice(0, -1);
  return `${s}...`;
}

/** Up to `max` lines that fit `width`; whatever does not fit is cut with "...". */
export function wrapLines(font: PDFFont, textIn: string, size: number, width: number, max: number): string[] {
  const words = pdfSafe(textIn).trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = "";
  for (let i = 0; i < words.length; i++) {
    const next = cur ? `${cur} ${words[i]}` : words[i];
    if (font.widthOfTextAtSize(next, size) <= width) { cur = next; continue; }
    if (cur) lines.push(cur);
    if (lines.length === max) { cur = ""; break; }
    cur = words[i];
  }
  if (cur && lines.length < max) lines.push(cur);
  const used = lines.join(" ").split(/\s+/).length;
  if (words.length > used && lines.length) lines[lines.length - 1] = fit(font, `${lines[lines.length - 1]}...`, size, width);
  return lines.map((l) => fit(font, l, size, width));
}

export async function buildPdf(h: ExportHeader, rows: readonly ExportRow[], L: ExportLabels): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(pdfSafe(`${h.orgName} - ${h.from} / ${h.to}`));
  doc.setProducer("samehere");
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const money = (u: bigint | string) => formatUnits(u, h.decimals);
  const t = totalsOf(rows);
  let page: PDFPage = doc.addPage([W, H]);
  let y = H - M;
  const text = (s: string, x: number, size = 9, f = font, color = INK) => page.drawText(pdfSafe(s), { x, y, size, font: f, color });
  const link = (url: string, x: number, w: number) => {
    const annot = doc.context.obj({ Type: "Annot", Subtype: "Link", Rect: [x, y - 2, x + w, y + 9], Border: [0, 0, 0], A: { Type: "Action", S: "URI", URI: PDFString.of(url) } });
    page.node.addAnnot(doc.context.register(annot));
  };

  text("samehere", M, 10, bold, OCEAN); y -= 20;
  // Identity: the logo (or the initials on the brand color), the name and a short description beside it.
  const S = 40, ix = M, iy = y - 14, tx = M + S + 10;
  let drawn = false;
  if (h.logoPng) {
    try { page.drawImage(await doc.embedPng(h.logoPng), { x: ix, y: iy, width: S, height: S }); drawn = true; } catch { drawn = false; }
  }
  if (!drawn) {
    page.drawRectangle({ x: ix, y: iy, width: S, height: S, color: OCEAN });
    const ini = pdfSafe(initialsOf(h.orgName));
    page.drawText(ini, { x: ix + (S - bold.widthOfTextAtSize(ini, 16)) / 2, y: iy + S / 2 - 6, size: 16, font: bold, color: rgb(1, 1, 1) });
  }
  text(fit(bold, h.orgName, 18, W - M - tx), tx, 18, bold); y -= 15;
  for (const line of wrapLines(font, h.description ?? "", 9, W - M - tx, 2)) { text(line, tx, 9, font, MUTED); y -= 12; }
  y = Math.min(y, iy) - 8;
  const meta: [string, string][] = [[L.network, h.network], [L.treasury, h.treasuryAddress], [L.asset, h.assetCode], [L.period, `${h.from} / ${h.to}`], [L.generated, h.generatedAt]];
  for (const [k, v] of meta) { text(`${k}:`, M, 9, bold); text(v, M + 90, 9); y -= 13; }
  y -= 4;
  const totals: [string, string][] = [[L.deposits, money(h.depositsUnits)], [L.totalRequests, String(t.count)], [L.totalRequested, money(t.requested)], [L.totalPaid, money(t.paid)], [L.totalPending, money(t.pending)], [L.totalRejected, money(t.rejected)]];
  let x = M;
  for (const [k, v] of totals) { text(k, x, 8, font, MUTED); y -= 12; text(`${v}`, x, 11, bold); y += 12; x += 130; }
  y -= 34;

  const header = () => {
    let cx = M;
    const labels: Record<string, string> = { date: L.date, requester: L.requester, category: L.category, description: L.description, amount: `${L.amount} (${h.assetCode})`, status: L.status, receipt: L.receipt, tx: L.transaction };
    for (const c of COLS) { text(fit(bold, labels[c.k], 8, c.w - 4), cx, 8, bold, MUTED); cx += c.w; }
    y -= 4; page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.7, color: STONE }); y -= 12;
  };
  header();
  for (const r of rows) {
    if (y < M + 16) { page = doc.addPage([W, H]); y = H - M; header(); }
    let cx = M;
    const cells: Record<string, string> = { date: r.date, requester: r.requester, category: r.category ?? "", description: r.description, amount: money(r.amountUnits), status: L.statuses[r.status] };
    for (const c of COLS) {
      if (c.k === "receipt" || c.k === "tx") {
        const url = c.k === "receipt" ? r.receiptUrl : r.txUrl;
        if (url) { text(c.k === "receipt" ? L.receipt : L.transaction, cx, 8, font, OCEAN); link(url, cx, c.w - 6); }
      } else text(fit(font, cells[c.k], 9, c.w - 6), cx, 9);
      cx += c.w;
    }
    y -= 15;
  }
  if (rows.length === 0) text("-", M, 9);
  doc.getPages().forEach((p, i, all) => p.drawText(`${i + 1} / ${all.length}`, { x: W - M - 30, y: 18, size: 8, font, color: MUTED }));
  return doc.save();
}
