import { createHash } from "node:crypto";

/** SHA-256 over the file bytes, lowercase hex. Server-side only (node:crypto). */
export function receiptSha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

export const isSha256Hex = (s: string) => /^[0-9a-f]{64}$/.test(s);
