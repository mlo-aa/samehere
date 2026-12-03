import { vi } from "vitest";
vi.mock("server-only", () => ({}));
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { LOGO_MAX_BYTES } from "@/domain/orgProfile";
import { LogoError, processLogo, sniffLogo } from "./logoImage";

const solid = (w: number, h: number, c = "#1257a6") => sharp({ create: { width: w, height: h, channels: 3, background: c } });
const svg = (inner = "", attrs = "") => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="300" height="100" ${attrs}><rect width="300" height="100" fill="#17a"/>${inner}</svg>`);
const fails = async (input: Uint8Array) => processLogo(input).then(() => null, (e) => e as LogoError);
const dims = async (png: Buffer) => { const m = await sharp(png).metadata(); return { w: m.width, h: m.height, f: m.format }; };

describe("what the bytes really are", () => {
  it("recognises PNG, JPEG and WebP by their content, never by name", async () => {
    expect(sniffLogo(await solid(8, 8).png().toBuffer())).toBe("png");
    expect(sniffLogo(await solid(8, 8).jpeg().toBuffer())).toBe("jpeg");
    expect(sniffLogo(await solid(8, 8).webp().toBuffer())).toBe("webp");
  });
  it("refuses anything else, even when it is called .png", async () => {
    for (const bad of [Buffer.from("MZ\x90\x00 an executable"), Buffer.from("<html><script>alert(1)</script></html>"), Buffer.from("GIF89a....."), Buffer.from("%PDF-1.7"), Buffer.alloc(20)]) {
      expect(sniffLogo(bad)).toBeNull();
      expect((await fails(bad))?.message).toBe("Use a PNG, JPG or WebP image.");
    }
  });
});

describe("processLogo: square 512 px PNG", () => {
  it("crops a wide picture to a square and resizes it to 512x512 PNG, for every accepted format", async () => {
    const inputs = [await solid(800, 200).png().toBuffer(), await solid(300, 900).jpeg().toBuffer(), await solid(64, 32).webp().toBuffer()];
    for (const input of inputs) {
      const { png, hash } = await processLogo(input);
      expect(await dims(png)).toEqual({ w: 512, h: 512, f: "png" });
      expect(hash).toMatch(/^[0-9a-f]{12}$/);
    }
  });
  it("the same picture gives the same file name hash, a different picture a different one", async () => {
    const a = await processLogo(await solid(100, 100, "#ff0000").png().toBuffer());
    expect((await processLogo(await solid(100, 100, "#ff0000").png().toBuffer())).hash).toBe(a.hash);
    expect((await processLogo(await solid(100, 100, "#00ff00").png().toBuffer())).hash).not.toBe(a.hash);
  });
  it("is limited to 1 MB, refuses empty files, truncated images and absurdly large pictures", async () => {
    expect((await fails(Buffer.alloc(0)))?.message).toBe("Choose an image.");
    const big = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(LOGO_MAX_BYTES)]);
    const tooBig = await fails(big);
    expect(tooBig?.status).toBe(413);
    expect(tooBig?.message).toBe("The image is too big. The maximum is 1 MB.");
    const broken = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("garbage that is not a png")]);
    expect((await fails(broken))?.message).toBe("We could not read that image. Try another one.");
    const bomb = await solid(6000, 6000).png({ compressionLevel: 9 }).toBuffer(); // small file, 36 million pixels
    expect(bomb.byteLength).toBeLessThan(LOGO_MAX_BYTES);
    expect((await fails(bomb))?.message).toBe("We could not read that image. Try another one.");
  });
});

describe("SVG is not accepted at all", () => {
  const msg = "Use a PNG, JPG or WebP image.";
  const samples: [string, Buffer][] = [
    ["a plain SVG", svg()],
    ["an SVG with an XML prolog", Buffer.from('<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg"><rect width="5" height="5"/></svg>')],
    ["an SVG with a script", svg("<script>alert(1)</script>")],
    ["an SVG with an external image", svg('<image href="https://evil.test/x.png" width="10" height="10"/>')],
    ["an SVG with entities", Buffer.from('<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY x SYSTEM "file:///etc/passwd">]><svg xmlns="http://www.w3.org/2000/svg">&x;</svg>')],
    ["an SVG with a BOM", Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), svg()])],
  ];
  for (const [name, input] of samples) {
    it(`refuses ${name}, before any decoder sees it`, async () => {
      expect(sniffLogo(input)).toBeNull();
      const e = await fails(input);
      expect(e).toBeInstanceOf(LogoError);
      expect(e?.message).toBe(msg);
    });
  }
  it("an SVG renamed .png or sent as image/png is still an SVG, and still refused", async () => {
    expect((await fails(svg()))?.message).toBe(msg); // the name and declared type are never consulted
  });
});
