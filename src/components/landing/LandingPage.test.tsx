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
  it("offers the language switch in the footer", () => expect(es).toContain("Language / Idioma"));
});
