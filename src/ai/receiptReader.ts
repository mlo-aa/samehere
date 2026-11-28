// Receipt reading behind an interface, so the provider can change. AI only SUGGESTS: nothing in src/ai may
// create proposals, approve, sign or move money (CLAUDE.md rule 6); an ESLint rule blocks imports of chain/server code here.
import type { ReceiptFields } from "@/domain/receiptFields";

export interface ReceiptExtraction extends ReceiptFields { confidence: number }

export type ReceiptReadResult =
  | { status: "ok"; extraction: ReceiptExtraction }
  | { status: "unavailable"; reason: string }
  | { status: "error"; reason: string };

export interface ReceiptReader {
  read(input: { bytes: Uint8Array; mimeType: string }): Promise<ReceiptReadResult>;
}

/** Placeholder until the AI reader exists: always says "not available", which sends the user to the manual flow. */
export class UnavailableReceiptReader implements ReceiptReader {
  async read(): Promise<ReceiptReadResult> {
    return { status: "unavailable", reason: "Automatic receipt reading is not available yet. Fill in the receipt details by hand." };
  }
}

export const getReceiptReader = (): ReceiptReader => new UnavailableReceiptReader();
