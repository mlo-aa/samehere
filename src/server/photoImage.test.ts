import { vi } from "vitest";
vi.mock("server-only", () => ({}));
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { PHOTO_MAX_BYTES } from "@/domain/publicProfile";
import { processPhoto, PhotoError } from "./photoImage";

const base = (w = 3000, h = 2000) => sharp({ create: { width: w, height: h, channels: 3, background: "#1257a6" } });
const fails = (b: Uint8Array) => processPhoto(b).then(() => null, (e) => e as PhotoError);

describe("processPhoto", () => {
  it("fits JPG, PNG and WebP inside 1600 px and re-encodes as WebP", async () => {
    for (const buf of [await base().jpeg().toBuffer(), await base().png().toBuffer(), await base().webp().toBuffer()]) {
      const { webp, hash } = await processPhoto(buf);
      const m = await sharp(webp).metadata();
      expect(m.format).toBe("webp");
      expect(Math.max(m.width!, m.height!)).toBe(1600);
      expect(hash).toMatch(/^[0-9a-f]{12}$/);
    }
  });
  it("does not enlarge small photos", async () => {
    const m = await sharp((await processPhoto(await base(400, 300).jpeg().toBuffer())).webp).metadata();
    expect([m.width, m.height]).toEqual([400, 300]);
  });
  it("removes EXIF and GPS data", async () => {
    const withExif = await base(600, 400).jpeg().withExif({ IFD0: { Copyright: "Secret Author" }, IFD3: { GPSLatitudeRef: "N", GPSLatitude: "40/1 0/1 0/1" } }).toBuffer();
    expect((await sharp(withExif).metadata()).exif).toBeDefined(); // the input really had it
    const { webp } = await processPhoto(withExif);
    const out = await sharp(webp).metadata();
    expect(out.exif).toBeUndefined();
    expect(webp.includes(Buffer.from("Secret Author"))).toBe(false);
  });
  it("refuses what is not a raster image, empty files and files over 5 MB", async () => {
    expect((await fails(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>")))?.message).toBe("Use a PNG, JPG or WebP image.");
    expect((await fails(Buffer.alloc(0)))?.message).toBe("Choose an image.");
    const big = await fails(Buffer.alloc(PHOTO_MAX_BYTES + 1));
    expect(big?.status).toBe(413);
    expect((await fails(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(50, 1)])))?.message).toBe("We could not read that image. Try another one.");
  });
});
