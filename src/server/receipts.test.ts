import { describe, expect, it } from "vitest";
import { UnavailableReceiptReader, type ReceiptReader } from "@/ai/receiptReader";
import { MAX_RECEIPT_BYTES } from "@/domain/receiptFile";
import { receiptSha256 } from "@/domain/receipt";
import { ReceiptError, finalizeReceipt, type ReceiptPorts } from "./receipts";

const ORG = "10000000-0000-4000-8000-00000000000a", EXP = "50000000-0000-4000-8000-0000000000b1";
const PATH = `${ORG}/${EXP}/receipt.pdf`;
const PDF = new TextEncoder().encode("%PDF-1.4\n%test receipt");
// sha256sum of exactly those bytes, computed independently with the system tool:
const PDF_SHA256 = "79707ed61e985a3e04e91754ad5b519705aeadceab715298f968457875b40b6c";

function ports(files: Record<string, Uint8Array>) {
  const saved: { expenseId: string; path: string; sha256: string; aiStatus: string }[] = [];
  const removed: string[] = [];
  const p: ReceiptPorts = {
    download: async (path) => files[path] ?? null,
    remove: async (path) => { removed.push(path); delete files[path]; },
    save: async (expenseId, r) => { saved.push({ expenseId, ...r }); },
  };
  return { p, saved, removed, files };
}
const run = (p: ReceiptPorts, over: Partial<{ path: string; alreadyHasReceipt: boolean }> = {}, reader: ReceiptReader = new UnavailableReceiptReader()) =>
  finalizeReceipt(p, reader, { orgId: ORG, expenseId: EXP, path: PATH, alreadyHasReceipt: false, ...over });
const fail = (promise: Promise<unknown>) => promise.then(() => null, (e: ReceiptError) => ({ code: e.code, status: e.status }));

describe("hash of the receipt (computed by the server)", () => {
  it("matches an independently computed SHA-256 of the exact bytes", () => {
    expect(receiptSha256(PDF)).toBe(PDF_SHA256);
  });
  it("finalize stores the hash of the bytes it READ, not anything the client says", async () => {
    const { p, saved } = ports({ [PATH]: PDF });
    const r = await run(p);
    expect(r.sha256).toBe(PDF_SHA256);
    expect(saved).toEqual([{ expenseId: EXP, path: PATH, sha256: PDF_SHA256, aiStatus: "manual" }]);
  });
  it("a different file gives a different hash", async () => {
    const other = new TextEncoder().encode("%PDF-1.4\n%test receipt!");
    const { p } = ports({ [PATH]: other });
    expect((await run(p)).sha256).not.toBe(PDF_SHA256);
  });
});

describe("finalizeReceipt validation", () => {
  it("accepts a valid file of exactly 5 MB", async () => {
    const big = new Uint8Array(MAX_RECEIPT_BYTES); big.set(PDF);
    const { p, saved } = ports({ [PATH]: big });
    expect((await run(p)).mime).toBe("application/pdf");
    expect(saved).toHaveLength(1);
  });
  it("rejects and DELETES a file over 5 MB, a wrong type and an empty file; nothing is saved", async () => {
    const tooBig = new Uint8Array(MAX_RECEIPT_BYTES + 1); tooBig.set(PDF);
    for (const [bytes, expected] of [[tooBig, "too_large"], [new TextEncoder().encode("GIF89a.."), "bad_type"], [Uint8Array.of(0x4d, 0x5a, 0x90), "bad_type"], [new Uint8Array(), "empty"]] as const) {
      const { p, saved, removed, files } = ports({ [PATH]: bytes });
      expect(await fail(run(p))).toEqual({ code: expected, status: 422 });
      expect(saved).toHaveLength(0);
      expect(removed).toEqual([PATH]);
      expect(files[PATH]).toBeUndefined();
    }
  });
  it("reports a missing upload, a duplicate attachment and a path that is not its own", async () => {
    expect(await fail(run(ports({}).p))).toEqual({ code: "not_uploaded", status: 404 });
    expect(await fail(run(ports({ [PATH]: PDF }).p, { alreadyHasReceipt: true }))).toEqual({ code: "already_attached", status: 409 });
    for (const path of [`${ORG}/50000000-0000-4000-8000-0000000000b9/x.pdf`, `${ORG}/${EXP}/../x.pdf`, "other/path.pdf"]) {
      const { p, saved } = ports({ [path]: PDF });
      expect(await fail(run(p, { path })), path).toEqual({ code: "bad_path", status: 400 });
      expect(saved).toHaveLength(0);
    }
  });
});

describe("ReceiptReader (placeholder)", () => {
  it("says 'unavailable' and the flow stays manual", async () => {
    const r = await new UnavailableReceiptReader().read();
    expect(r.status).toBe("unavailable");
    const { p } = ports({ [PATH]: PDF });
    expect(await run(p)).toMatchObject({ aiStatus: "manual", reader: "unavailable" });
  });
  it("a reader that throws or errors does not break the flow", async () => {
    const boom: ReceiptReader = { read: async () => { throw new Error("provider down"); } };
    const { p, saved } = ports({ [PATH]: PDF });
    expect(await run(p, {}, boom)).toMatchObject({ aiStatus: "manual", reader: "error" });
    expect(saved).toHaveLength(1);
  });
  it("even an 'ok' reading cannot skip the manual details: the status stays manual", async () => {
    const smart: ReceiptReader = { read: async () => ({ status: "ok", extraction: { provider: "X", amountUnits: "1", currency: "USDC", date: "2026-01-01", category: "other", confidence: 0.99 } }) };
    const { p } = ports({ [PATH]: PDF });
    expect(await run(p, {}, smart)).toMatchObject({ aiStatus: "manual", reader: "ok" });
  });
});
