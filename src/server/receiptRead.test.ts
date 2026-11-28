import { describe, expect, it, vi } from "vitest";
import { getReceiptReader, UnavailableReceiptReader, type ReceiptReader } from "@/ai/receiptReader";
import { receiptSha256 } from "@/domain/receipt";
import { compareAmounts } from "@/domain/receiptFields";
import { demoReceiptPdf, DEMO_RECEIPT_SHA256 } from "@/server/demo/story";
import { createRateLimiter } from "./rateLimit";
import { readReceiptForForm } from "./receiptRead";

const PDF = new TextEncoder().encode("%PDF-1.4\n%fake\n%%EOF");

describe("readReceiptForForm (what the form endpoint returns)", () => {
  const fake = (r: Awaited<ReturnType<ReceiptReader["read"]>> | Error): ReceiptReader => ({ read: async () => { if (r instanceof Error) throw r; return r; } });
  const ok = { status: "ok" as const, extraction: { provider: "Venue Demo SA", amountUnits: "1000000000", currency: "USDC", date: "2026-01-15", category: "venue" as const, confidence: 0.9 } };
  it("ok: returns the suggestion", async () => {
    expect(await readReceiptForForm(fake(ok), PDF, 6)).toEqual({ status: "ok", suggestion: ok.extraction });
  });
  it("failure, unavailable, a throwing reader and an invalid file never throw: the manual flow continues", async () => {
    expect(await readReceiptForForm(fake({ status: "error", reason: "x" }), PDF, 6)).toEqual({ status: "error", reason: "x" });
    expect(await readReceiptForForm(new UnavailableReceiptReader(), PDF, 6)).toMatchObject({ status: "unavailable" });
    expect(await readReceiptForForm(fake(new Error("boom")), PDF, 6)).toMatchObject({ status: "error" });
    expect(await readReceiptForForm(fake(ok), new TextEncoder().encode("not a receipt"), 6)).toMatchObject({ status: "error" });
  });
  it("a file over the function body limit is not sent to the reader", async () => {
    const reader = { read: vi.fn() };
    const big = new Uint8Array(4_000_001); big.set(PDF);
    expect(await readReceiptForForm(reader, big, 6)).toMatchObject({ status: "unavailable" });
    expect(reader.read).not.toHaveBeenCalled();
  });
  it("a reading whose amount differs from the requested one is flagged by the domain comparison", async () => {
    const r = await readReceiptForForm(fake({ ...ok, extraction: { ...ok.extraction, amountUnits: "1200000000" } }), PDF, 6);
    if (r.status !== "ok") throw new Error("expected ok");
    const cmp = compareAmounts("1000000000", r.suggestion.amountUnits);
    expect(cmp).toMatchObject({ matches: false, differenceUnits: "-200000000" });
    expect(compareAmounts("1000000000", ok.extraction.amountUnits).matches).toBe(true);
  });
});

// Optional: the real API with the demo receipt. Skipped without ANTHROPIC_API_KEY.
describe.skipIf(!process.env.ANTHROPIC_API_KEY)("real API (demo receipt)", () => {
  it("reads the demo receipt: venue, 1000, the pinned file hash", async () => {
    const bytes = demoReceiptPdf();
    expect(receiptSha256(bytes)).toBe(DEMO_RECEIPT_SHA256());
    const r = await getReceiptReader().read({ bytes, mimeType: "application/pdf", decimals: 6 });
    expect(r).toMatchObject({ status: "ok", extraction: { amountUnits: "1000000000", category: "venue", date: "2026-01-15" } });
  }, 60_000);
});

describe("rate limit for readings", () => {
  it("20 per hour per user, then refused; other users and the next hour are unaffected", () => {
    let t = 0;
    const lim = createRateLimiter(20, 3600_000, () => t);
    for (let i = 0; i < 20; i++) expect(lim.take("u1")).toBe(true);
    expect(lim.take("u1")).toBe(false);
    expect(lim.take("u2")).toBe(true);
    t = 3600_001;
    expect(lim.take("u1")).toBe(true);
  });
});
