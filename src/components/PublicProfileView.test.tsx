import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { PublicFund, PublicProfile } from "@/server/publicPage";
import { PublicFundView, PublicProfileView } from "./PublicProfileView";
import RequestTimeline from "./RequestTimeline";
import { buildTimeline } from "@/domain/timeline";
import { translator } from "@/i18n";
import { readFileSync } from "node:fs";

const header = { slug: "casa-comun-ab12", orgName: "Casa Común", description: "Una casa para todas.", logoUrl: null, links: [{ url: "https://casa.org", label: "casa.org" }], asset: { code: "USDC", decimals: 6 }, chain: "stellar" as const };
const fund = { id: "f1", name: "Evento", description: "Fiesta", budgetUnits: "80000000", receivedUnits: "50000000", spentUnits: "5000000", paymentCount: 1 };
const profile: PublicProfile = { ...header, funds: [fund] };
const detail: PublicFund = {
  ...header, fund, metrics: [{ value: "120", label: "personas asistieron" }], photos: [{ url: "https://x.supabase.co/storage/v1/object/public/fund-photos/o/f/photo-0123456789ab.webp", caption: "La cena" }],
  payments: [{ amountUnits: "5000000", category: "venue", provider: "Salón Sur", receiptSha256: "b".repeat(64), signature: "paySig1abcdefghijklmnop", explorerUrl: "https://stellar.expert/explorer/testnet/tx/paySig1", requestedAt: "2026-02-01T10:00:00Z", verifiedAt: "2026-02-02T12:30:00Z", needed: 2 }],
};

describe("PublicProfileView", () => {
  const en = renderToStaticMarkup(<PublicProfileView d={profile} />);
  it("shows identity, links and each public fund with assigned, received and spent, linking to its page", () => {
    expect(en).toContain("Casa Común"); expect(en).toContain('href="https://casa.org"'); expect(en).toContain('rel="noopener noreferrer nofollow"');
    expect(en).toContain('href="/c/casa-comun-ab12/f/f1"');
    expect(en).toContain("80 USDC"); expect(en).toContain("50 USDC"); expect(en).toContain("5 USDC");
  });
  it("never shows a total balance or an available amount", () => {
    expect(en).not.toMatch(/Available|Balance|Disponible|Saldo/);
  });
  it("is empty-state friendly and available in Spanish", () => {
    expect(renderToStaticMarkup(<PublicProfileView d={{ ...profile, funds: [] }} locale="es" />)).toContain("Esta comunidad todavía no compartió ningún fondo.");
    expect(renderToStaticMarkup(<PublicProfileView d={profile} locale="es" />)).toContain("Recibido");
  });
});

describe("PublicFundView", () => {
  const en = renderToStaticMarkup(<PublicFundView d={detail} />);
  it("shows figures, the payment with provider, explorer link and only the receipt hash", () => {
    expect(en).toContain("Evento"); expect(en).toContain("Salón Sur");
    expect(en).toContain('href="https://stellar.expert/explorer/testnet/tx/paySig1"');
    expect(en).toContain("bbbbbb…bbbbbb"); expect(en).not.toContain("b".repeat(64));
    expect(en).not.toMatch(/@|\.pdf|receipts\//);
  });
  it("labels the manual metrics as reported by the community, and shows photos with captions", () => {
    expect(en).toContain("120"); expect(en).toContain("Reported by the community");
    expect(en).toContain("La cena"); expect(en).toContain("fund-photos");
    expect(renderToStaticMarkup(<PublicFundView d={detail} locale="es" />)).toContain("Reportado por la comunidad");
  });
  it("omits impact and photos sections when there are none", () => {
    const h = renderToStaticMarkup(<PublicFundView d={{ ...detail, metrics: [], photos: [] }} />);
    expect(h).not.toContain("Reported by the community"); expect(h).not.toContain("fund-photos");
  });
  it("renders no <main>, no people's names and no roles in the summary timeline", () => {
    expect(en).not.toContain("<main");
    expect(en).not.toMatch(/Requester|Admin|Verified by the server/);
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
  it("the animation respects reduced motion", () => {
    expect(readFileSync("src/styles/surfaces.css", "utf8")).toMatch(/prefers-reduced-motion: reduce\)\s*\{[^}]*\.timeline/s);
  });
  it("every role label has a Spanish translation", () => {
    const es = translator("es");
    for (const r of ["Requester", "Admin", "Verified by the server"]) expect(es(r)).not.toBe(r);
  });
});
