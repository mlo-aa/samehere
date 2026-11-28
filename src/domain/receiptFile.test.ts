import { describe, expect, it } from "vitest";
import {
  MAX_RECEIPT_BYTES, ReceiptFileError, detectReceiptMime, isOwnReceiptPath, receiptObjectPath, sanitizeFileName, validateReceiptBytes, validateReceiptMeta,
} from "./receiptFile";

const JPG = Uint8Array.of(0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46);
const PNG = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0);
const PDF = new TextEncoder().encode("%PDF-1.7\n1 0 obj");
const GIF = new TextEncoder().encode("GIF89a....");
const EXE = Uint8Array.of(0x4d, 0x5a, 0x90, 0);
const SVG = new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'></svg>");
const code = (fn: () => unknown) => { try { fn(); return "ok"; } catch (e) { return e instanceof ReceiptFileError ? e.code : "other"; } };

describe("receipt type (from the real bytes, not the name or the declared type)", () => {
  it("accepts JPG, PNG and PDF", () => {
    expect(detectReceiptMime(JPG)).toBe("image/jpeg");
    expect(detectReceiptMime(PNG)).toBe("image/png");
    expect(detectReceiptMime(PDF)).toBe("application/pdf");
    expect(validateReceiptBytes(PDF, "application/pdf")).toBe("application/pdf");
  });
  it("rejects GIF, SVG, executables, text and empty content", () => {
    for (const bad of [GIF, SVG, EXE, new TextEncoder().encode("hello"), Uint8Array.of(0xff, 0xd8)]) expect(code(() => validateReceiptBytes(bad)), String(bad.slice(0, 4))).toBe("bad_type");
    expect(code(() => validateReceiptBytes(new Uint8Array()))).toBe("empty");
  });
  it("rejects a file that lies about its type (an .exe renamed or declared as a PDF)", () => {
    expect(code(() => validateReceiptBytes(EXE, "application/pdf"))).toBe("bad_type");
    expect(code(() => validateReceiptBytes(PNG, "application/pdf"))).toBe("type_mismatch");
    expect(code(() => validateReceiptBytes(PDF, "image/png"))).toBe("type_mismatch");
  });
});

describe("receipt size (max 5 MB)", () => {
  const sized = (n: number) => { const b = new Uint8Array(n); b.set(PDF); return b; };
  it("accepts exactly 5 MB and rejects 5 MB + 1 byte", () => {
    expect(MAX_RECEIPT_BYTES).toBe(5242880);
    expect(validateReceiptBytes(sized(MAX_RECEIPT_BYTES))).toBe("application/pdf");
    expect(code(() => validateReceiptBytes(sized(MAX_RECEIPT_BYTES + 1)))).toBe("too_large");
  });
  it("the same boundary applies to what the browser declares", () => {
    const meta = (size: number, type = "image/png", name = "r.png") => ({ name, type, size });
    expect(code(() => validateReceiptMeta(meta(MAX_RECEIPT_BYTES)))).toBe("ok");
    expect(code(() => validateReceiptMeta(meta(MAX_RECEIPT_BYTES + 1)))).toBe("too_large");
    expect(code(() => validateReceiptMeta(meta(0)))).toBe("empty");
    expect(code(() => validateReceiptMeta(meta(1.5)))).toBe("empty");
    expect(code(() => validateReceiptMeta(meta(10, "image/gif")))).toBe("bad_type");
    expect(code(() => validateReceiptMeta(meta(10, "image/svg+xml")))).toBe("bad_type");
    expect(code(() => validateReceiptMeta(meta(10, "image/png", "  ")))).toBe("bad_name");
    for (const t of ["image/jpeg", "image/png", "application/pdf"]) expect(code(() => validateReceiptMeta(meta(10, t)))).toBe("ok");
  });
});

describe("file names and storage paths", () => {
  it("sanitizes traversal, folders, spaces, accents and emoji", () => {
    expect(sanitizeFileName("../../etc/passwd")).toBe("passwd");
    expect(sanitizeFileName("C:\\Users\\me\\recibo final.PDF")).toBe("recibo-final.pdf");
    expect(sanitizeFileName("Factura Café ñandú 🎉.png")).toBe("Factura-Cafe-nandu.png");
    expect(sanitizeFileName("....")).toBe("receipt");
    expect(sanitizeFileName("a".repeat(300) + ".jpg").length).toBeLessThanOrEqual(66);
  });
  it("builds org/expense/file and recognizes only its own paths", () => {
    const org = "10000000-0000-4000-8000-00000000000a", exp = "50000000-0000-4000-8000-0000000000b1";
    const p = receiptObjectPath(org, exp, "My Receipt.PDF");
    expect(p).toBe(`${org}/${exp}/My-Receipt.pdf`);
    expect(isOwnReceiptPath(p, org, exp)).toBe(true);
    expect(isOwnReceiptPath(p, org, "50000000-0000-4000-8000-0000000000b2")).toBe(false);
    for (const bad of [`${org}/${exp}/../x.pdf`, `${org}/${exp}/a/b.pdf`, `${org}/${exp}/`, `${org}/${exp}/..`, `other/${exp}/x.pdf`, `${org}/${exp}/ spaced.pdf`, `${org}/${exp}/a\\b.pdf`]) {
      expect(isOwnReceiptPath(bad, org, exp), bad).toBe(false);
    }
  });
});
