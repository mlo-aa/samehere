// Server-side receipt finalization: the file was uploaded straight to the private bucket by the browser
// (with the user's own session). Here the SERVER reads the real bytes back, checks them, hashes them, and records the result.
import { isOwnReceiptPath, validateReceiptBytes, ReceiptFileError, type ReceiptMime } from "@/domain/receiptFile";
import { receiptSha256 } from "@/domain/receipt";

export class ReceiptError extends Error {
  constructor(message: string, readonly status: number, readonly code: string) {
    super(message);
    this.name = "ReceiptError";
  }
}

export interface ReceiptPorts {
  /** Reads the object with the user's session (so storage RLS applies). null if it is not there. */
  download(path: string): Promise<Uint8Array | null>;
  /** Removes a rejected upload (server side). */
  remove(path: string): Promise<void>;
  save(expenseId: string, r: { path: string; sha256: string; aiStatus: "manual" | "ok" }): Promise<void>;
}

export interface FinalizeResult { sha256: string; mime: ReceiptMime; aiStatus: "manual" | "ok" }

export async function finalizeReceipt(
  ports: ReceiptPorts,
  i: { orgId: string; expenseId: string; path: string; alreadyHasReceipt: boolean },
): Promise<FinalizeResult> {
  if (i.alreadyHasReceipt) throw new ReceiptError("This request already has a receipt", 409, "already_attached");
  if (!isOwnReceiptPath(i.path, i.orgId, i.expenseId)) throw new ReceiptError("Invalid receipt path", 400, "bad_path");

  const bytes = await ports.download(i.path);
  if (!bytes) throw new ReceiptError("The file was not uploaded. Try again.", 404, "not_uploaded");

  let mime: ReceiptMime;
  try {
    mime = validateReceiptBytes(bytes);
  } catch (e) {
    if (e instanceof ReceiptFileError) {
      await ports.remove(i.path); // never keep a file that failed validation
      throw new ReceiptError(e.message, 422, e.code);
    }
    throw e;
  }

  const sha256 = receiptSha256(bytes); // computed here, on the bytes the server read, never taken from the client
  // AI reading is NOT done here: it happens earlier (src/server/receiptRead.ts, before the request exists) and only pre-fills
  // the form. What gets stored is always what the person confirmed, so the status stays "manual".
  const aiStatus: "manual" | "ok" = "manual";
  await ports.save(i.expenseId, { path: i.path, sha256, aiStatus });
  return { sha256, mime, aiStatus };
}
