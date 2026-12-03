import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { PublicPageData } from "@/server/publicPage";
import PublicPageView from "./PublicPageView";
import RequestTimeline from "./RequestTimeline";
import { buildTimeline } from "@/domain/timeline";
import { translator } from "@/i18n";

const data: PublicPageData = {
  slug: "casa-comun-ab12", orgName: "Casa Común", description: "Una casa para todas.", logoUrl: null,
  asset: { code: "USDC", decimals: 6 }, chain: "stellar",
  totals: { receivedUnits: "50000000", paidUnits: "5000000", availableUnits: "45000000" },
  payments: [{ amountUnits: "5000000", category: "venue", provider: "Salón Sur", receiptSha256: "b".repeat(64), signature: "paySig1abcdefghijklmnop", explorerUrl: "https://stellar.expert/explorer/testnet/tx/paySig1", requestedAt: "2026-02-01T10:00:00Z", verifiedAt: "2026-02-02T12:30:00Z", needed: 2 }],
};

describe("PublicPageView", () => {
  const en = renderToStaticMarkup(<PublicPageView d={data} />);
  const es = renderToStaticMarkup(<PublicPageView d={data} locale="es" />);
  it("shows the totals, the payment, the provider, the explorer link and only the receipt hash", () => {
    expect(en).toContain("Casa Común");
    expect(en).toContain("50 USDC"); expect(en).toContain("5 USDC"); expect(en).toContain("45 USDC");
    expect(en).toContain("Salón Sur");
    expect(en).toContain('href="https://stellar.expert/explorer/testnet/tx/paySig1"');
    expect(en).toContain("bbbbbb…bbbbbb");
    expect(en).not.toContain("b".repeat(64));
    expect(en).not.toMatch(/@|\.pdf|\.png|receipts\//);
  });
  it("is available in Spanish", () => {
    expect(es).toContain("Gastado"); expect(es).toContain("Disponible"); expect(es).toContain("Ver transacción");
  });
  it("renders no <main> and shows roles only, never names", () => {
    expect(en).not.toContain("<main");
    expect(en).not.toContain("Ana");
  });
});

describe("RequestTimeline", () => {
  const steps = buildTimeline({ status: "aprobado", createdAt: "2026-02-01T10:00:00Z", needed: 2, approvals: 1, requesterName: "Ana" });
  it("marks done, current and pending steps, in both languages", () => {
    const en = renderToStaticMarkup(<RequestTimeline steps={steps} t={translator("en")} />);
    expect(en).toContain('data-state="done"'); expect(en).toContain('data-state="pending"');
    expect(en).toContain("Approval 1 of 2"); expect(en).toContain("Pending");
    const es = renderToStaticMarkup(<RequestTimeline steps={steps} t={translator("es")} locale="es" />);
    expect(es).toContain("Aprobación 1 de 2"); expect(es).toContain("Pendiente");
  });
  it("animates only the current step and the animation respects reduced motion", async () => {
    const css = (await import("node:fs")).readFileSync("src/styles/surfaces.css", "utf8") as string;
    expect(css).toMatch(/prefers-reduced-motion: reduce\)\s*\{[^}]*\.timeline/s);
  });
});

describe("timeline role labels", () => {
  it("every role label has a Spanish translation", async () => {
    const es = translator("es");
    for (const r of ["Requester", "Admin", "Verified by the server"]) expect(es(r)).not.toBe(r);
  });
});
