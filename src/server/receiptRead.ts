// "Read this receipt" for the new-request form: the file is validated, shown to the AI reader and the result comes back as a
// SUGGESTION for the form. Nothing is stored, no request is created. Any failure degrades to the manual flow, never to a blocking error.
import type { ReceiptReader, ReceiptExtraction } from "@/ai/receiptReader";
import { createRateLimiter } from "./rateLimit";
import { validateReceiptBytes, ReceiptFileError } from "@/domain/receiptFile";

/** Vercel functions accept ~4.5 MB bodies; a bigger receipt is still valid (5 MB) but is typed by hand. */
export const AI_READ_MAX_BYTES = 4 * 1000 * 1000;

export type ReadForForm =
  | { status: "ok"; suggestion: ReceiptExtraction }
  | { status: "unavailable" | "error"; reason: string };

export async function readReceiptForForm(reader: ReceiptReader, bytes: Uint8Array, decimals: number): Promise<ReadForForm> {
  if (bytes.length > AI_READ_MAX_BYTES) return { status: "unavailable", reason: "This file is too large for automatic reading. Fill in the details by hand." };
  let mime;
  try { mime = validateReceiptBytes(bytes); } catch (e) {
    if (e instanceof ReceiptFileError) return { status: "error", reason: e.message };
    return { status: "error", reason: "The file could not be checked" };
  }
  const r = await reader.read({ bytes, mimeType: mime, decimals }).catch(() => ({ status: "error" as const, reason: "Automatic reading failed" }));
  return r.status === "ok" ? { status: "ok", suggestion: r.extraction } : { status: r.status, reason: r.reason };
}

/** ~20 readings per user per hour: beyond that the form simply goes manual. */
export const RECEIPT_READS_PER_HOUR = 20;
export const receiptReadLimiter = createRateLimiter(RECEIPT_READS_PER_HOUR, 3600_000);
export const RATE_LIMITED: ReadForForm = { status: "unavailable", reason: "Automatic reading is paused for now (too many readings). Fill in the details by hand." };
