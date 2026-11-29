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
});
