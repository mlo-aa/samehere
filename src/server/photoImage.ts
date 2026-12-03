// Turns an uploaded photo into the one we store: validated by what the bytes REALLY are (PNG, JPEG or WebP; never the file name or the
// browser's MIME type), rotated by the camera's orientation, fitted inside 1600 px and re-encoded as WebP. Re-encoding drops every
// piece of metadata (EXIF, GPS position, camera, author), because sharp keeps none unless asked to.
import "server-only";
import crypto from "node:crypto";
import sharp from "sharp";
import { PHOTO_MAX_BYTES, PHOTO_MAX_SIDE } from "@/domain/publicProfile";
import { LogoError, sniffLogo } from "./logoImage";

export class PhotoError extends LogoError {}

export async function processPhoto(input: Uint8Array): Promise<{ webp: Buffer; hash: string }> {
  if (input.byteLength === 0) throw new PhotoError("Choose an image.");
  if (input.byteLength > PHOTO_MAX_BYTES) throw new PhotoError("The photo is too big. The maximum is 5 MB.", 413);
  const kind = sniffLogo(input);
  if (!kind) throw new PhotoError("Use a PNG, JPG or WebP image.");
  try {
    const source = sharp(Buffer.from(input), { limitInputPixels: 50_000_000, failOn: "error" });
    if ((await source.metadata()).format !== kind) throw new PhotoError("We could not read that image. Try another one.");
    const webp = await source.rotate().resize(PHOTO_MAX_SIDE, PHOTO_MAX_SIDE, { fit: "inside", withoutEnlargement: true }).webp({ quality: 80 }).toBuffer();
    return { webp, hash: crypto.createHash("sha256").update(webp).digest("hex").slice(0, 12) };
  } catch (e) {
    if (e instanceof PhotoError) throw e;
    throw new PhotoError("We could not read that image. Try another one.");
  }
}
