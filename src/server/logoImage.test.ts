import { vi } from "vitest";
vi.mock("server-only", () => ({}));
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { LOGO_MAX_BYTES } from "@/domain/orgProfile";
import { LogoError, assertSafeSvg, processLogo, sniffLogo } from "./logoImage";

const solid = (w: number, h: number, c = "#1257a6") => sharp({ create: { width: w, height: h, channels: 3, background: c } });
const svg = (inner = "", attrs = "") => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="300" height="100" ${attrs}><rect width="300" height="100" fill="#17a"/>${inner}</svg>`);
const fails = async (input: Uint8Array) => processLogo(input).then(() => null, (e) => e as LogoError);
const dims = async (png: Buffer) => { const m = await sharp(png).metadata(); return { w: m.width, h: m.height, f: m.format }; };

describe("what the bytes really are", () => {
  it("recognises PNG, JPEG, WebP and SVG by their content, never by name", async () => {
    expect(sniffLogo(await solid(8, 8).png().toBuffer())).toBe("png");
    expect(sniffLogo(await solid(8, 8).jpeg().toBuffer())).toBe("jpeg");
    expect(sniffLogo(await solid(8, 8).webp().toBuffer())).toBe("webp");
    expect(sniffLogo(svg())).toBe("svg");
    expect(sniffLogo(Buffer.from('<?xml version="1.0"?>\n<!-- hi -->\n<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBe("svg");
  });
  it("refuses anything else, even when it is called .png", async () => {
    for (const bad of [Buffer.from("MZ\x90\x00 an executable"), Buffer.from("<html><script>alert(1)</script></html>"), Buffer.from("GIF89a....."), Buffer.from("%PDF-1.7"), Buffer.alloc(20)]) {
      expect(sniffLogo(bad)).toBeNull();
      expect((await fails(bad))?.message).toBe("Use a PNG, JPG, WebP or SVG image.");
    }
  });
});

describe("processLogo: square 512 px PNG", () => {
  it("crops a wide picture to a square and resizes it to 512x512 PNG, for every accepted format", async () => {
    const inputs = [await solid(800, 200).png().toBuffer(), await solid(300, 900).jpeg().toBuffer(), await solid(64, 32).webp().toBuffer(), svg()];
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

describe("SVG is sanitized", () => {
  const dangerous: [string, Buffer][] = [
    ["script", svg("<script>alert(1)</script>")],
    ["event handler", svg("", 'onload="alert(1)"')],
    ["foreignObject", svg("<foreignObject><div>hi</div></foreignObject>")],
    ["external image", svg('<image href="https://evil.test/x.png" width="10" height="10"/>')],
    ["xlink external image", svg('<image xlink:href="http://evil.test/x.png"/>')],
    ["data: image", svg('<image href="data:image/png;base64,AAAA"/>')],
    ["link", svg('<a href="https://evil.test"><rect width="5" height="5"/></a>')],
    ["javascript: url", svg('<a href="javascript:alert(1)"><rect/></a>')],
    ["css url()", svg('<rect style="fill:url(https://evil.test/x)" width="1" height="1"/>')],
    ["@import", svg("<style>@import 'https://evil.test/a.css';</style>")],
    ["entity", Buffer.from('<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY x SYSTEM "file:///etc/passwd">]><svg xmlns="http://www.w3.org/2000/svg">&x;</svg>')],
  ];
  for (const [name, input] of dangerous) {
    it(`refuses an SVG with ${name}`, async () => {
      const e = await fails(input);
      expect(e).toBeInstanceOf(LogoError);
      expect(e?.message).toBe("That SVG contains something we cannot accept. Export it again as a plain image.");
    });
  }
  it("accepts a plain SVG, including local #id references (gradients), and the output has no SVG left in it", async () => {
    const ok = svg('<defs><linearGradient id="g"><stop offset="0" stop-color="#fff"/></linearGradient></defs><circle r="20" cx="50" cy="50" fill="url(#g)"/>');
    expect(() => assertSafeSvg(ok.toString())).not.toThrow();
    const { png } = await processLogo(ok);
    expect(sniffLogo(png)).toBe("png");
    expect(png.toString("latin1")).not.toContain("<svg");
  });
});
