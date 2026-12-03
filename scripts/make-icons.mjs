// Regenerates the PWA icons from src/app/icon.svg. Run: node scripts/make-icons.mjs
import { readFileSync } from "node:fs";
import sharp from "sharp";

const svg = readFileSync(new URL("../src/app/icon.svg", import.meta.url));
const BG = { r: 0xdc, g: 0xea, b: 0xf7, alpha: 1 }; // --color-sky-100
const out = (n) => new URL(`../public/icons/${n}`, import.meta.url).pathname;

async function icon(size, name, scale) {
  const logo = await sharp(svg, { density: 600 }).resize(Math.round(size * scale), Math.round(size * scale), { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
  await sharp({ create: { width: size, height: size, channels: 4, background: BG } }).composite([{ input: logo, gravity: "center" }]).png().toFile(out(name));
}
await icon(192, "icon-192.png", 0.62);
await icon(512, "icon-512.png", 0.62);
await icon(512, "icon-maskable-512.png", 0.5); // the maskable safe zone is the inner 80%; keep the mark well inside it
await icon(180, "apple-touch-icon.png", 0.62);
