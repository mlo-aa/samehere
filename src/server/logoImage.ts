// Turns an uploaded picture into the logo we store: validated by what the bytes REALLY are (never by the file name or the browser's
// MIME type), cropped to a square and resized to 512 px, and always re-encoded as PNG. Re-encoding is what makes SVG safe: the
// output is plain pixels, so nothing a file contained (scripts, external references) can ever run in a visitor's browser.
import "server-only";
import crypto from "node:crypto";
import sharp from "sharp";
import { LOGO_MAX_BYTES, LOGO_SIZE } from "@/domain/orgProfile";

export class LogoError extends Error {
  constructor(message: string, readonly status = 400) { super(message); this.name = "LogoError"; }
}

export type LogoKind = "png" | "jpeg" | "webp" | "svg";

/** What the bytes are, by their signature. SVG must look like an SVG document and nothing dangerous. */
export function sniffLogo(b: Uint8Array): LogoKind | null {
  const eq = (at: number, sig: number[]) => sig.every((v, i) => b[at + i] === v);
  if (b.length >= 8 && eq(0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "png";
  if (b.length >= 3 && eq(0, [0xff, 0xd8, 0xff])) return "jpeg";
  if (b.length >= 12 && eq(0, [0x52, 0x49, 0x46, 0x46]) && eq(8, [0x57, 0x45, 0x42, 0x50])) return "webp";
  const head = Buffer.from(b.subarray(0, 2048)).toString("utf8").replace(/^﻿/, "").trimStart();
  if (/^(<\?xml[^>]*\?>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE[\s\S]*?>\s*)?<svg[\s>]/i.test(head)) return "svg";
  return null;
}

/** Refuses SVGs that can run code or reach out: scripts, foreignObject, event handlers, entities, and any reference that is not local. */
export function assertSafeSvg(text: string): void {
  const bad = [
    /<\s*script/i, /<\s*foreignObject/i, /<!ENTITY/i, /<\s*iframe/i, /<\s*embed/i, /<\s*object/i,
    /\son[a-z]+\s*=/i,                       // onload=, onclick=...
    /javascript\s*:/i,
    /<\s*(image|use|feImage|a)\b[^>]*\b(xlink:)?href\s*=\s*["']\s*(?!#)/i, // only fragment references (#id) are allowed
    /url\(\s*["']?\s*(?!#)/i,                // CSS/attribute url() to anything but a local #id
    /@import/i,
  ];
  for (const re of bad) if (re.test(text)) throw new LogoError("That SVG contains something we cannot accept. Export it again as a plain image.");
}

export interface ProcessedLogo { png: Buffer; hash: string }

export async function processLogo(input: Uint8Array): Promise<ProcessedLogo> {
  if (input.byteLength === 0) throw new LogoError("Choose an image.");
  if (input.byteLength > LOGO_MAX_BYTES) throw new LogoError("The image is too big. The maximum is 1 MB.", 413);
  const kind = sniffLogo(input);
  if (!kind) throw new LogoError("Use a PNG, JPG, WebP or SVG image.");
  if (kind === "svg") assertSafeSvg(Buffer.from(input).toString("utf8"));
  try {
    // limitInputPixels stops "small file, enormous picture" bombs; rotate() applies the camera's orientation before cropping.
    const png = await sharp(Buffer.from(input), { limitInputPixels: 24_000_000, density: kind === "svg" ? 300 : undefined, failOn: "error" })
      .rotate()
      .resize(LOGO_SIZE, LOGO_SIZE, { fit: "cover", position: "centre", background: { r: 255, g: 255, b: 255, alpha: 0 } })
      .png({ compressionLevel: 9 })
      .toBuffer();
    if (png.byteLength > LOGO_MAX_BYTES) throw new LogoError("The image is too big. The maximum is 1 MB.", 413);
    return { png, hash: crypto.createHash("sha256").update(png).digest("hex").slice(0, 12) };
  } catch (e) {
    if (e instanceof LogoError) throw e;
    throw new LogoError("We could not read that image. Try another one.");
  }
}
