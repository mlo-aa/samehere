import { toCsv } from "@/domain/metrics";
import { formatUnits } from "@/domain/money";
import type { Metrics } from "./metricsData";

/** The CSV to attach to the application: a summary, then one row per contract, transaction and organization. Same figures as the page. */
export function metricsCsv(m: Metrics): string {
  const money = (u: string | null) => (u === null ? "" : formatUnits(u, m.asset.decimals));
  const rows: (string | number | null)[][] = [
    ["section", "name", "value", "date", "organization", `amount_${m.asset.code.toLowerCase()}`, "tx_hash", "explorer_url"],
    ["meta", "generated_at", m.generatedAt],
    ["meta", "range", m.range],
    ["meta", "include_test_organizations", m.includeTests ? "yes" : "no"],
    ["summary", "treasury_contracts_total", m.contracts.total],
    ["summary", "treasury_contracts_in_range", m.contracts.inRange],
    ["summary", "treasury_contracts_v2", m.contracts.v2],
    ["summary", "treasury_contracts_v1", m.contracts.v1],
    ["summary", "payments_executed", m.tx.payments],
    ["summary", "deposits", m.tx.deposits],
    ["summary", "admin_rotations", m.tx.rotations],
    ["summary", "approvals_minimum", m.tx.approvalsMin],
    ["summary", "volume_paid", money(m.volume.paidUnits)],
    ["summary", "volume_deposited", money(m.volume.depositedUnits)],
    ["summary", "volume_total", money(m.volume.totalUnits)],
    ["summary", "users", m.people.users],
    ["summary", "users_in_range", m.people.usersInRange],
    ["summary", "wallets_linked", m.people.wallets],
    ["summary", "wallets_linked_in_range", m.people.walletsInRange],
    ["summary", "active_admins", m.people.admins],
    ["summary", "organizations", m.people.orgs],
    ["summary", "organizations_in_range", m.people.orgsInRange],
    ["summary", "users_signed_in_last_7d", m.activity.active7],
    ["summary", "users_signed_in_last_30d", m.activity.active30],
    ...m.contracts.items.map((c) => ["contract", `${c.version} (${c.method})`, c.address, c.createdAt, c.name, null, null, c.url]),
    ...m.tx.items.map((t) => ["transaction", t.kind, null, t.at, t.org, money(t.amountUnits), t.hash, t.url]),
    ...m.people.perOrg.map((o) => ["members", o.org, o.total, null, o.org, null, null, `admins=${o.admins};requesters=${o.requesters};readers=${o.readers}`]),
    ...m.growth.users.map((w) => ["weekly_users", w.week, w.total, w.week, null, null, null, `added=${w.added}`]),
    ...m.growth.orgs.map((w) => ["weekly_organizations", w.week, w.total, w.week, null, null, null, `added=${w.added}`]),
  ];
  return toCsv(rows);
}
