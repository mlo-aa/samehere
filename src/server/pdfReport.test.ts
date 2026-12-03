import { PDFDocument, PDFName } from "pdf-lib";
import { describe, expect, it } from "vitest";
import type { ExportHeader, ExportLabels, ExportRow } from "@/domain/exportReport";
import { buildPdf, pdfSafe } from "./pdfReport";

const L: ExportLabels = {
  organization: "Organization", network: "Network", treasury: "Treasury", asset: "Asset", period: "Period", generated: "Generated", deposits: "Deposits",
  totalRequests: "Requests", totalRequested: "Requested", totalPaid: "Paid", totalPending: "Pending", totalRejected: "Rejected",
  date: "Date", requester: "Requester", category: "Category", description: "Description", amount: "Amount", status: "Status", receipt: "Receipt", transaction: "Transaction",
  statuses: { solicitado: "Requested", propuesto: "Awaiting approvals", aprobado: "Approved", pagado: "Paid", rechazado: "Rejected" },
};
const H: ExportHeader = { orgName: "Orbit Comunidad", network: "Stellar testnet", treasuryAddress: "CCVDMQDB", assetCode: "USDC", decimals: 7, from: "2026-12-01", to: "2026-12-31", generatedAt: "2026-12-15T10:00:00Z", depositsUnits: "30000000000" };
const row = (i: number): ExportRow => ({ date: "2026-12-02", requester: "Ana", category: "venue", description: `Alquiler del salón ${i} 😀 日本`, amountUnits: "10000000000", status: "pagado", receiptUrl: `https://x.test/orgs/o/expenses/${i}`, txUrl: `https://stellar.expert/explorer/testnet/tx/${i}` });

describe("buildPdf", () => {
  it("makes a valid PDF with the header text, and replaces characters the font cannot draw instead of failing", async () => {
    const bytes = await buildPdf(H, [row(1)], L);
    expect(Buffer.from(bytes.slice(0, 5)).toString()).toBe("%PDF-");
    const doc = await PDFDocument.load(bytes);
    expect(doc.getTitle()).toContain("Orbit Comunidad");
    expect(pdfSafe("salón 😀 日本\nok")).toBe("salón ? ?? ok");
  });
  it("paginates long reports and keeps a real link annotation per receipt and per transaction", async () => {
    const rows = Array.from({ length: 80 }, (_, i) => row(i));
    const doc = await PDFDocument.load(await buildPdf(H, rows, L));
    expect(doc.getPageCount()).toBeGreaterThan(2);
    let links = 0;
    for (const p of doc.getPages()) links += (p.node.Annots()?.size() ?? 0);
    expect(links).toBe(160);
    const first = doc.getPage(0).node.Annots()!.lookup(0) as unknown as { get(n: PDFName): unknown };
    expect(first.get(PDFName.of("Subtype"))?.toString()).toBe("/Link");
  });
  it("an empty range still produces a document", async () => {
    expect((await PDFDocument.load(await buildPdf(H, [], L))).getPageCount()).toBe(1);
  });
});
