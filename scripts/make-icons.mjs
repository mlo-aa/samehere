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

// Browser tab and home-screen icons for the App Router file conventions: the isotype alone (no tile) for the favicon, on the brand's sky for iOS
// (iOS paints transparent icons black).
import { writeFileSync } from "node:fs";
const app = (n) => new URL(`../src/app/${n}`, import.meta.url).pathname;
const logo = (size, scale) => sharp(svg, { density: 1200 }).resize(Math.round(size * scale), Math.round(size * scale), { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
const flat = async (size) => sharp({ create: { width: size, height: size, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite([{ input: await logo(size, 0.94), gravity: "center" }]).png().toBuffer();
await sharp({ create: { width: 180, height: 180, channels: 4, background: BG } }).composite([{ input: await logo(180, 0.62), gravity: "center" }]).png().toFile(app("apple-icon.png"));
// favicon.ico: 16 and 32 px, PNG-compressed entries, transparent.
const sizes = [16, 32];
const pngs = await Promise.all(sizes.map(flat));
const head = Buffer.alloc(6 + 16 * sizes.length);
head.writeUInt16LE(1, 2); head.writeUInt16LE(sizes.length, 4);
let offset = head.length;
sizes.forEach((s, i) => { const o = 6 + 16 * i; head[o] = s; head[o + 1] = s; head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6); head.writeUInt32LE(pngs[i].length, o + 8); head.writeUInt32LE(offset, o + 12); offset += pngs[i].length; });
writeFileSync(app("favicon.ico"), Buffer.concat([head, ...pngs]));
