// Opens pages at 360/390/768 px and fails on horizontal overflow; reports inputs under 16px and tap targets under 44px.
// Usage: BASE=http://localhost:3200 node scripts/responsive-check.mjs /,/login,/c/demo  [--shots=dir]
// Needs Playwright (global): NODE_PATH=$(npm root -g) node scripts/responsive-check.mjs ...
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
const { chromium } = createRequire(import.meta.url)("playwright");

const base = process.env.BASE ?? "http://localhost:3000";
const paths = (process.argv[2] ?? "/").split(",");
const shots = process.argv.find((a) => a.startsWith("--shots="))?.slice(8);
if (shots) mkdirSync(shots, { recursive: true });
const SIZES = [[360, 740], [390, 844], [768, 1024]];

const browser = await chromium.launch();
let bad = 0;
for (const [w, h] of SIZES) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, hasTouch: true, isMobile: w < 768 });
  for (const p of paths) {
    const page = await ctx.newPage();
    await page.goto(base + p, { waitUntil: "networkidle" });
    const r = await page.evaluate(() => {
      const el = document.documentElement;
      const wide = [...document.querySelectorAll("body *")].filter((n) => n.getBoundingClientRect().right > innerWidth + 1 && getComputedStyle(n).position !== "fixed" && !n.closest("[data-allow-scroll], .app-side-nav, [aria-hidden='true'], svg"))
        .slice(0, 5).map((n) => `${n.tagName.toLowerCase()}.${String(n.className).slice(0, 40)}`);
      const smallInputs = [...document.querySelectorAll("input:not([type=checkbox]):not([type=radio]):not([type=hidden]):not([type=file]), select, textarea")].filter((n) => parseFloat(getComputedStyle(n).fontSize) < 16).length;
      const small = [...document.querySelectorAll("a[href], button, [role=button], [role=switch]")].filter((n) => { const b = n.getBoundingClientRect(); return b.width > 0 && b.height > 0 && b.height < 43.5 && !n.closest(".sr-only") && getComputedStyle(n).display !== "inline"; }).slice(0, 5).map((n) => (n.textContent || n.getAttribute("aria-label") || "").trim().slice(0, 24));
      return { overflow: el.scrollWidth > innerWidth + 1, scrollWidth: el.scrollWidth, wide, smallInputs, small };
    });
    const flag = r.overflow || r.wide.length || r.smallInputs ? "FAIL" : r.small.length ? "warn" : "ok";
    if (flag === "FAIL") bad++;
    console.log(`${flag.padEnd(4)} ${w}px ${p}  scrollWidth=${r.scrollWidth}${r.wide.length ? " wide=" + r.wide.join("|") : ""}${r.smallInputs ? ` inputs<16px=${r.smallInputs}` : ""}${r.small.length ? ` taps<44=${r.small.join("|")}` : ""}`);
    if (shots) await page.screenshot({ path: `${shots}/${p.replace(/\W+/g, "_") || "home"}-${w}.png`, fullPage: true });
    await page.close();
  }
  await ctx.close();
}
await browser.close();
process.exit(bad ? 1 : 0);
