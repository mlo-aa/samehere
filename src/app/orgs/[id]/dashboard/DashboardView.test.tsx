import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { monthlyFlows, summarize } from "@/domain/opsDashboard";
import { translator } from "@/i18n";
import type { DashboardData } from "@/server/opsData";

vi.mock("next/link", () => ({ default: ({ href, children, ...p }: { href: string; children: React.ReactNode }) => <a href={href} {...p}>{children}</a> }));
const { default: DashboardView, runwayText, trimDecimals } = await import("./DashboardView");

const now = new Date("2026-12-15T12:00:00Z");
const flows = monthlyFlows({
  incomes: [{ amountUnits: "30000000000", at: new Date("2026-10-05T00:00:00Z") }],
  paid: [{ amountUnits: "6000000000", at: new Date("2026-11-10T00:00:00Z") }, { amountUnits: "2000000000", at: new Date("2026-12-10T00:00:00Z") }],
  balanceNow: 22_000_000_000n, now,
});
const base: DashboardData = {
  balanceUnits: "22000000000", flows, summary: summarize(flows, 22_000_000_000n), queueTruncated: false,
  queue: [
    { id: "q1", concept: "Old venue", amountUnits: "10000000", requester: "Ana", status: "propuesto", createdAt: new Date("2026-12-01T00:00:00Z"), daysWaiting: 14, stale: true, missing: ["Bea", "Cy"], approvals: 1, threshold: 2 },
    { id: "q2", concept: "Fresh catering", amountUnits: "5000000", requester: "Ben", status: "solicitado", createdAt: new Date("2026-12-15T00:00:00Z"), daysWaiting: 0, stale: false, missing: [], approvals: 0, threshold: null },
  ],
};
const renderWithOrg = (org: Record<string, unknown>) => renderToStaticMarkup(<DashboardView locale="en" orgId="o1" org={{ name: "Orbit Community", chain: "stellar", code: "USDC", decimals: 7, ...org }} data={base} now={now} t={translator("en")} />);
const render = (locale: "en" | "es", data = base) => renderToStaticMarkup(<DashboardView locale={locale} orgId="o1" org={{ name: "Orbit", chain: "stellar", code: "USDC", decimals: 7 }} data={data} now={now} t={translator(locale)} />);

describe("DashboardView", () => {
  const en = render("en");
  it("shows the balance with the network, this and last month, the average and the runway", () => {
    expect(en).toContain("2200 USDC (testnet)");
    expect(en).toContain("Runway");
    expect(en).toContain("Average monthly spend: 600 USDC (testnet)"); // Nov is the only complete month with payments: 600
    expect(en).toContain("3.6 months");                                // 2200 / 600
  });
  it("lists the queue oldest first with days, the slow badge, who still has to sign and direct links", () => {
    expect(en.indexOf("Old venue")).toBeLessThan(en.indexOf("Fresh catering"));
    expect(en).toContain("14 days waiting");
    expect(en).toContain("Slow: more than 3 days");
    expect(en).toContain("Still to sign: Bea, Cy");
    expect(en).toContain('href="/orgs/o1/expenses/q1"');
    expect(en).toContain("Today");
    expect(en.match(/Slow: more than 3 days/g)).toHaveLength(1); // the fresh one has no badge
  });
  it("has the export form: dates, CSV and PDF, posting to the admin-only route", () => {
    expect(en).toContain('action="/api/orgs/o1/report/export"');
    expect(en).toContain('name="from"'); expect(en).toContain('name="to"');
    expect(en).toContain('value="csv"'); expect(en).toContain('value="pdf"');
  });
  it("draws the chart with an accessible table for each of the 6 months", () => {
    expect(en).toContain('role="img"');
    expect(en.match(/<tr>/g)!.length).toBe(7); // header + 6 months
  });
  it("is fully translated in Spanish", () => {
    const es = render("es");
    for (const s of ["Panel de tesorería", "Cola de aprobaciones", "14 días en espera", "Lenta: más de 3 días", "Faltan por firmar: Bea, Cy", "Descargar CSV", "Autonomía"]) expect(es, s).toContain(s);
    expect(es).not.toContain("Approval queue");
  });
  it("pauses the figures (but keeps the queue and the export) when the chain cannot be read", () => {
    const html = render("en", { ...base, balanceUnits: null, flows: null, summary: null });
    expect(html).toContain("figures are paused");
    expect(html).toContain("Old venue");
    expect(html).toContain("Download CSV");
  });
  it("an empty queue says so, and runway text covers no spending and very long runways", () => {
    expect(render("en", { ...base, queue: [] })).toContain("Nothing is waiting");
    const t = translator("en");
    expect(runwayText(null, t)).toBe("No payments yet");
    expect(runwayText(1000n, t)).toBe("99+ months");
    expect(runwayText(55n, t)).toBe("5.5 months");
  });
});

describe("trimDecimals", () => {
  it("truncates to 2 decimals without rounding up or leaving trailing zeros", () => {
    expect(trimDecimals("566.6666666", 2)).toBe("566.66");
    expect(trimDecimals("1000", 2)).toBe("1000");
    expect(trimDecimals("0.5", 2)).toBe("0.5");
    expect(trimDecimals("12.0049", 2)).toBe("12");
  });
});

describe("DashboardView identity", () => {
  it("shows the logo and description of the community when it has them", () => {
    const html = renderWithOrg({ logoUrl: "https://x.test/logo.png", description: "Neighbors helping neighbors" });
    expect(html).toContain('src="https://x.test/logo.png"');
    expect(html).toContain("Neighbors helping neighbors");
  });
  it("falls back to the initials on the brand color without a logo", () => {
    const html = renderWithOrg({});
    expect(html).toContain('data-testid="org-initials"');
    expect(html).toContain(">OC<");
    expect(html).not.toContain("org-logo");
  });
});
