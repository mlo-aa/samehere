import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => undefined }), usePathname: () => "/" }));
const { default: LandingPage } = await import("./LandingPage");

describe("landing in two languages", () => {
  const en = renderToStaticMarkup(<LandingPage locale="en" />);
  const es = renderToStaticMarkup(<LandingPage locale="es" />);
  it("English keeps the original copy", () => {
    expect(en).toContain("Shared money.");
    expect(en).toContain("Create an account");
    expect(en).toContain("How it works");
  });
  it("Spanish translates the hero, the steps, the security section and the call to action", () => {
    for (const s of ["Dinero compartido.", "Decisiones compartidas.", "Crear una cuenta", "Cómo funciona", "Seguridad y transparencia", "Empezar la cuenta compartida."]) expect(es, s).toContain(s);
    expect(es).not.toContain("Create an account");
    expect(es).not.toContain("Shared decisions.");
  });
  it("the three feature icons live below the blue card (no overlap that paints the card over them) with their own gradient ids", () => {
    for (const html of [en, es]) {
      const ideas = html.slice(html.indexOf('aria-labelledby="ideas-title"'));
      const list = ideas.slice(ideas.indexOf("<ul"), ideas.indexOf("</ul>"));
      expect(list).not.toMatch(/-mt-\d/);
      for (const n of [1, 2, 3]) { expect(list).toContain(`id="idea-g${n}"`); expect(list).toContain(`url(#idea-g${n})`); }
    }
  });
  it("the brand is lower case in both, and both pages link to sign-in without showing the dashboard", () => {
    for (const html of [en, es]) {
      expect(html).toContain("samehere");
      expect(html).not.toMatch(/SameHere/);
      expect(html).toContain('href="/login"');
      expect(html).not.toMatch(/Your organizations|Organizaciones<\/h2>/);
    }
  });
  it("marks the language of the content for assistive technology (the root layout stays lang=en)", () => {
    expect(es).toContain('lang="es"');
    expect(en).toContain('lang="en"');
    expect(es).not.toContain('<div lang="en"');
  });
  it("embeds the launch video right after the hero, accessible in both languages, without autoplay", () => {
    for (const [html, label] of [[en, "samehere demo video"], [es, "video demo de samehere"]] as const) {
      expect(html).toContain(`aria-label="${label}"`);
      expect(html).toContain('src="/video/samehere-demo.mp4"');
      expect(html).toContain('poster="/video/samehere-demo-poster.jpg"');
      expect(html).toContain('preload="metadata"');
      expect(html).toMatch(/<video[^>]*\bcontrols\b/);
      expect(html).toMatch(/<video[^>]*\bplaysInline\b|<video[^>]*\bplaysinline\b/i);
      expect(html).toMatch(/<video[^>]*\bmuted\b/);
      expect(html).not.toMatch(/<video[^>]*autoplay/i);
      expect(html.indexOf("<video")).toBeGreaterThan(html.indexOf("<h1"));
      expect(html.indexOf("<video")).toBeLessThan(html.indexOf("id=\"bento-title\""));
    }
  });
  it("offers the language switch in the footer", () => expect(es).toContain("Language / Idioma"));
  it("the only photo on the landing is the hero sky: every other section is built from the shared textures and glass", () => {
    for (const html of [en, es]) {
      expect((html.match(/<img/g) ?? []).length).toBe(1);
      expect(html).toContain("sky-3.jpg");
      expect(html).not.toMatch(/sky-[12]\.jpg/);
      expect(html).toContain("field-bg");     // diffuse light + dots + grain
      expect(html).toContain("glass-card");   // the cards
    }
  });
  it("tells the story in five pinned steps, with an accessible plain-text version", () => {
    for (const [html, titles] of [
      [en, ["The community receives USDC", "Someone asks, with a receipt", "Two of three approve", "The payment goes out on Stellar", "Everything is traceable"]],
      [es, ["La comunidad recibe USDC", "Alguien pide, con recibo", "Dos de tres aprueban", "El pago sale por Stellar", "Todo se puede rastrear"]],
    ] as const) {
      expect((html.match(/class="story-panel"/g) ?? []).length).toBe(5);
      expect((html.match(/class="story-sentinel"/g) ?? []).length).toBe(5);
      expect(html).toMatch(/<ol class="sr-only">/);
      for (const title of titles) expect(html).toContain(title);
      expect(html).toContain('data-state="active"');                       // the first step is the one shown on the server
      expect((html.match(/data-state="active"/g) ?? []).length).toBe(1);
      expect(html).toContain("<noscript><style>.story-track");            // no JavaScript: panels stack, fully drawn
    }
  });
});
