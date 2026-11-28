// Receipt file rules. Pure (no node imports): the browser uses them for fast feedback and the server enforces them.
export const MAX_RECEIPT_BYTES = 5 * 1024 * 1024; // 5 MB
export const RECEIPT_MIME_TYPES = ["image/jpeg", "image/png", "application/pdf"] as const;
export type ReceiptMime = (typeof RECEIPT_MIME_TYPES)[number];

export class ReceiptFileError extends Error {
  constructor(message: string, readonly code: "empty" | "too_large" | "bad_type" | "type_mismatch" | "bad_name") {
    super(message);
    this.name = "ReceiptFileError";
  }
}

const startsWith = (b: Uint8Array, sig: number[], at = 0) => b.length >= at + sig.length && sig.every((v, i) => b[at + i] === v);

/** The REAL type, from the first bytes. The browser-declared type and the file name are never trusted. */
export function detectReceiptMime(bytes: Uint8Array): ReceiptMime | null {
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  // PDF: "%PDF-" at the very start (some producers put a few bytes before it; accept within the first 1024 like most readers).
  const head = bytes.subarray(0, 1024);
  for (let i = 0; i + 5 <= head.length; i++) if (startsWith(head, [0x25, 0x50, 0x44, 0x46, 0x2d], i)) return "application/pdf";
  return null;
}

/** Cheap checks on what the browser tells us (name, declared type, size), before uploading anything. */
export function validateReceiptMeta(m: { name: string; type: string; size: number }): void {
  if (!Number.isInteger(m.size) || m.size <= 0) throw new ReceiptFileError("The file is empty", "empty");
  if (m.size > MAX_RECEIPT_BYTES) throw new ReceiptFileError("The file is larger than 5 MB", "too_large");
  if (!(RECEIPT_MIME_TYPES as readonly string[]).includes(m.type)) throw new ReceiptFileError("Only JPG, PNG or PDF files are accepted", "bad_type");
  if (!m.name.trim() || m.name.length > 200) throw new ReceiptFileError("The file name is not valid", "bad_name");
}

/** The authoritative check, on the bytes the server actually has. Returns the detected type. */
export function validateReceiptBytes(bytes: Uint8Array, declaredType?: string): ReceiptMime {
  if (bytes.length === 0) throw new ReceiptFileError("The file is empty", "empty");
  if (bytes.length > MAX_RECEIPT_BYTES) throw new ReceiptFileError("The file is larger than 5 MB", "too_large");
  const real = detectReceiptMime(bytes);
  if (!real) throw new ReceiptFileError("The file is not a JPG, PNG or PDF", "bad_type");
  if (declaredType && declaredType !== real) throw new ReceiptFileError(`The file says it is ${declaredType} but its content is ${real}`, "type_mismatch");
  return real;
}

/** A storage-safe file name: no folders, no traversal, ASCII only, bounded length, extension kept. */
export function sanitizeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  const dot = base.lastIndexOf(".");
  const stem = (dot > 0 ? base.slice(0, dot) : base).normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^[-.]+|[-.]+$/g, "").slice(0, 60);
  const ext = (dot > 0 ? base.slice(dot + 1) : "").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5);
  const safeStem = stem || "receipt";
  return ext ? `${safeStem}.${ext}` : safeStem;
}

/** Objects live at `org_id/expense_id/file` (the bucket policies key on those two folders). */
export const receiptObjectPath = (orgId: string, expenseId: string, fileName: string) => `${orgId}/${expenseId}/${sanitizeFileName(fileName)}`;

/** True only for `org/expense/<single safe segment>`, so a client cannot point us at someone else's object. */
export function isOwnReceiptPath(path: string, orgId: string, expenseId: string): boolean {
  const prefix = `${orgId}/${expenseId}/`;
  if (!path.startsWith(prefix)) return false;
  const file = path.slice(prefix.length);
  return file.length > 0 && !file.includes("/") && !file.includes("\\") && file !== "." && file !== ".." && file === sanitizeFileName(file);
}
