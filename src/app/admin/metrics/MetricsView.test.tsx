import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import MetricsView from "./MetricsView";
import type { Metrics } from "@/server/metricsData";

const base: Metrics = {
  generatedAt: "2026-12-09T12:00:00.000Z", range: "30d", includeTests: false, testFlagAvailable: false, asset: { code: "USDC", decimals: 7 },
  contracts: { total: 1, inRange: 1, v2: 1, v1: 0, estimated: 0, items: [{ orgId: "o", name: "Orbit", address: "CABCDEFGH1234", createdAt: "2026-12-08T00:00:00Z", isTest: false, version: "v2", method: "wasm hash", wasmHash: "b067acd1" + "0".repeat(56), url: "https://stellar.expert/explorer/testnet/contract/CABCDEFGH1234" }] },
  tx: { payments: 1, deposits: 0, rotations: 0, approvalsMin: 2, items: [{ kind: "payment", at: "2026-12-08T10:00:00Z", org: "Orbit", amountUnits: "30000000", hash: "a".repeat(64), url: "https://stellar.expert/explorer/testnet/tx/" + "a".repeat(64), approvals: 2 }] },
  volume: { paidUnits: "30000000", depositedUnits: "0", totalUnits: "30000000" },
  people: { users: 3, usersInRange: 3, wallets: 2, walletsInRange: 2, admins: 1, orgs: 1, orgsInRange: 1, perOrg: [{ org: "Orbit", admins: 1, requesters: 1, readers: 0, total: 2, isTest: false }] },
  activity: { active7: 2, active30: 3, activeOrgs: 1 },
  growth: { weeks: 2, users: [{ week: "2026-12-01", added: 1, total: 1 }, { week: "2026-12-08", added: 2, total: 3 }], orgs: [{ week: "2026-12-01", added: 0, total: 0 }, { week: "2026-12-08", added: 1, total: 1 }] },
};

describe("MetricsView", () => {
  const html = renderToStaticMarkup(<MetricsView m={base} />);
  it("shows the figures, the explorer links and the export button that keeps the filters", () => {
    expect(html).toContain("3 USDC");
    expect(html).toContain('href="/admin/metrics/export?range=30d"');
    expect(html).toContain("https://stellar.expert/explorer/testnet/tx/" + "a".repeat(64));
    expect(html).toContain("Run migration 0016");
  });
  it("range links and the test switch keep each other's state", () => {
    expect(html).toContain('href="/admin/metrics?range=7d"');
    expect(html).toContain('href="/admin/metrics?range=30d&amp;tests=1"');
    expect(renderToStaticMarkup(<MetricsView m={{ ...base, includeTests: true }} />)).toContain('href="/admin/metrics?range=all&amp;tests=1"');
  });
});
