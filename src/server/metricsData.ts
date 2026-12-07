import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { inspectTreasury, type ContractFacts } from "@/chain/stellar";
import { chartWeeks, inRange, rangeStart, sumUnits, weeklyGrowth, type MetricsRange, type WeekPoint } from "@/domain/metrics";
import { fetchAllRows } from "@/lib/paginate";
import { TtlCache } from "./ttlCache";

// Everything the private /admin/metrics page shows. Reads with the service role (RLS would hide other people's organizations), so this
// module is imported only by routes that already checked the allow-list (src/server/metricsAccess.ts).

export const EXPLORER = "https://stellar.expert/explorer/testnet";
export const txUrl = (hash: string) => `${EXPLORER}/tx/${hash}`;
export const contractUrl = (id: string) => `${EXPLORER}/contract/${id}`;
/** Treasuries created before the v2 contract was released (2026-12-06) are v1 when the chain cannot be asked. */
export const V2_RELEASE = "2026-12-06T00:00:00Z";

type Row = Record<string, unknown>;
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const factsCache = new TtlCache<ContractFacts>(5 * 60_000);

export interface ContractItem { orgId: string; name: string; address: string; createdAt: string; isTest: boolean; version: "v2" | "v1"; method: "wasm hash" | "version()" | "date (estimated)"; wasmHash: string | null; url: string }
export interface TxItem { kind: "payment" | "deposit" | "rotation"; at: string; org: string; amountUnits: string | null; hash: string | null; url: string; /** payments: the approvals the chain required (the organization's threshold) */ approvals?: number }
export interface OrgMembers { org: string; admins: number; requesters: number; readers: number; total: number; isTest: boolean }

export interface Metrics {
  generatedAt: string; range: MetricsRange; includeTests: boolean;
  /** false until migration 0016 is applied: nothing can be marked as a test yet. */
  testFlagAvailable: boolean;
  asset: { code: string; decimals: number };
  contracts: { total: number; inRange: number; v2: number; v1: number; estimated: number; items: ContractItem[] };
  tx: { payments: number; deposits: number; rotations: number; approvalsMin: number; items: TxItem[] };
  volume: { paidUnits: string; depositedUnits: string; totalUnits: string };
  people: { users: number; usersInRange: number; wallets: number; walletsInRange: number; admins: number; orgs: number; orgsInRange: number; perOrg: OrgMembers[] };
  activity: { active7: number; active30: number; activeOrgs: number };
  growth: { users: WeekPoint[]; orgs: WeekPoint[]; weeks: number };
}

export interface MetricsDeps { db: SupabaseClient; now?: Date; rpcUrl: string; v2Hash?: string; inspect?: typeof inspectTreasury }

async function all(db: SupabaseClient, table: string, columns: string): Promise<Row[]> {
  return fetchAllRows<Row>((from, to) => db.from(table).select(columns).order("id", { ascending: true }).range(from, to) as unknown as PromiseLike<{ data: Row[] | null; error: { message: string } | null }>);
}

async function listUsers(db: SupabaseClient): Promise<{ id: string; created_at: string; last_sign_in_at: string | null }[]> {
  const out: { id: string; created_at: string; last_sign_in_at: string | null }[] = [];
  for (let page = 1; page <= 100; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error(`Could not read users: ${error.message}`);
    out.push(...data.users.map((u) => ({ id: u.id, created_at: u.created_at, last_sign_in_at: u.last_sign_in_at ?? null })));
    if (data.users.length < 1000) break;
  }
  return out;
}

export async function loadMetrics(range: MetricsRange, includeTests: boolean, deps: MetricsDeps): Promise<Metrics> {
  const { db } = deps;
  const now = deps.now ?? new Date();
  const start = rangeStart(range, now);
  const inspect = deps.inspect ?? inspectTreasury;

  // Organizations. Before migration 0016 there is no is_test column: read without it and say so.
  let orgRows: Row[]; let testFlagAvailable = true;
  try { orgRows = await all(db, "organizations", "id, name, chain, treasury_address, multisig_ref, threshold, asset, created_at, is_test"); }
  catch { testFlagAvailable = false; orgRows = await all(db, "organizations", "id, name, chain, treasury_address, multisig_ref, threshold, asset, created_at"); }
  const stellar = orgRows.filter((o) => o.chain === "stellar" && str(o.treasury_address));
  const orgs = stellar.filter((o) => includeTests || o.is_test !== true);
  const orgById = new Map(orgs.map((o) => [str(o.id), o]));
  const testOrgIds = new Set(stellar.filter((o) => o.is_test === true).map((o) => str(o.id)));

  const [members, proposals, expenses, incomes, events, wallets, users] = await Promise.all([
    all(db, "members", "id, org_id, user_id, role, wallet_verified_at"),
    all(db, "proposals", "id, expense_id, execute_signature, verified_at, created_at"),
    all(db, "expenses", "id, org_id, amount_units, status"),
    all(db, "incomes", "id, org_id, chain_signature, amount_units, block_time, detected_at"),
    all(db, "events", "id, org_id, type, payload, created_at"),
    fetchAllRows<Row>((from, to) => db.from("user_wallets").select("user_id, created_at").order("user_id", { ascending: true }).range(from, to) as unknown as PromiseLike<{ data: Row[] | null; error: { message: string } | null }>),
    listUsers(db),
  ]);

  const asset = (orgs[0]?.asset as { code?: string; decimals?: number } | undefined) ?? {};
  const decimals = typeof asset.decimals === "number" ? asset.decimals : 7;

  // 1. Contracts: ask the chain which WASM each one runs. If it cannot be read, fall back to the creation date.
  const facts = await Promise.all(orgs.map(async (o): Promise<ContractFacts | null> => {
    const addr = str(o.treasury_address);
    const cached = deps.inspect ? undefined : factsCache.get(addr);
    if (cached) return cached;
    try { const f = await inspect(deps.rpcUrl, addr, deps.v2Hash); if (f.version !== null && !deps.inspect) factsCache.set(addr, f); return f.version !== null ? f : null; } catch { return null; }
  }));
  const contractItems: ContractItem[] = orgs.map((o, i) => {
    const f = facts[i]; const created = str(o.created_at); const addr = str(o.treasury_address);
    const byDate = Date.parse(created) < Date.parse(V2_RELEASE) ? "v1" : "v2";
    const version: "v2" | "v1" = f?.version != null ? (f.version >= 2 ? "v2" : "v1") : byDate;
    const method: ContractItem["method"] = f?.version != null ? (f.wasmHash && deps.v2Hash && f.wasmHash === deps.v2Hash.toLowerCase() ? "wasm hash" : "version()") : "date (estimated)";
    return { orgId: str(o.id), name: str(o.name), address: addr, createdAt: created, isTest: o.is_test === true, version, method, wasmHash: f?.wasmHash ?? null, url: contractUrl(addr) };
  }).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const contractsInRange = contractItems.filter((c) => inRange(c.createdAt, start, now));

  // 2. Transactions on the chain.
  const expenseById = new Map(expenses.map((e) => [str(e.id), e]));
  const items: TxItem[] = [];
  for (const p of proposals) {
    const e = expenseById.get(str(p.expense_id)); const org = e ? orgById.get(str(e.org_id)) : undefined;
    const hash = str(p.execute_signature);
    if (!e || !org || !hash || e.status !== "pagado") continue;
    const at = str(p.verified_at) || str(p.created_at);
    if (inRange(at, start, now)) items.push({ kind: "payment", at, org: str(org.name), amountUnits: str(e.amount_units), hash, url: txUrl(hash), approvals: typeof org.threshold === "number" ? org.threshold : 0 });
  }
  for (const inc of incomes) {
    const org = orgById.get(str(inc.org_id)); const hash = str(inc.chain_signature);
    if (!org || !hash) continue;
    const at = str(inc.block_time) || str(inc.detected_at);
    if (inRange(at, start, now)) items.push({ kind: "deposit", at, org: str(org.name), amountUnits: str(inc.amount_units), hash: /^[0-9a-f]{64}$/i.test(hash) ? hash : null, url: /^[0-9a-f]{64}$/i.test(hash) ? txUrl(hash) : contractUrl(str(org.treasury_address)) });
  }
  // A rotation is recorded as an event without its transaction hash: link the treasury contract instead.
  for (const ev of events) {
    const org = orgById.get(str(ev.org_id));
    const payload = (ev.payload ?? {}) as { method?: string };
    if (!org || ev.type !== "admin.activated" || payload.method !== "team-rotation") continue;
    if (inRange(str(ev.created_at), start, now)) items.push({ kind: "rotation", at: str(ev.created_at), org: str(org.name), amountUnits: null, hash: null, url: contractUrl(str(org.treasury_address)) });
  }
  items.sort((a, b) => b.at.localeCompare(a.at));
  const payments = items.filter((i) => i.kind === "payment"); const deposits = items.filter((i) => i.kind === "deposit");
  // Approvals are not stored per transaction: every executed payment needed at least `threshold` of them on the chain.
  const approvalsMin = payments.reduce((n, p) => n + (p.approvals ?? 0), 0);

  // 3. Volume.
  const paid = sumUnits(payments.map((p) => p.amountUnits ?? "0")); const dep = sumUnits(deposits.map((d) => d.amountUnits ?? "0"));

  // 4. People. With "include tests" off, someone whose only organizations are test ones is not counted.
  const orgsOfUser = new Map<string, string[]>();
  for (const m of members) if (m.user_id) orgsOfUser.set(str(m.user_id), [...(orgsOfUser.get(str(m.user_id)) ?? []), str(m.org_id)]);
  const onlyTests = (id: string) => { const l = orgsOfUser.get(id); return !!l && l.length > 0 && l.every((x) => testOrgIds.has(x)); };
  const realUsers = users.filter((u) => includeTests || !onlyTests(u.id));
  const realWallets = wallets.filter((w) => includeTests || !onlyTests(str(w.user_id)));
  const adminIds = new Set(members.filter((m) => m.role === "admin" && m.wallet_verified_at && orgById.has(str(m.org_id))).map((m) => str(m.user_id)).filter(Boolean));
  const perOrg: OrgMembers[] = orgs.map((o) => {
    const ms = members.filter((m) => m.org_id === o.id);
    return { org: str(o.name), admins: ms.filter((m) => m.role === "admin").length, requesters: ms.filter((m) => m.role === "solicitante").length, readers: ms.filter((m) => m.role === "lector").length, total: ms.length, isTest: o.is_test === true };
  }).sort((a, b) => b.total - a.total);

  // 5. Activity and growth.
  const since = (days: number) => new Date(now.getTime() - days * 86_400_000);
  const active = (days: number) => realUsers.filter((u) => inRange(u.last_sign_in_at, since(days), now)).length;
  const touched = new Set<string>();
  for (const ev of events) if (orgById.has(str(ev.org_id)) && inRange(str(ev.created_at), since(30), now)) touched.add(str(ev.org_id));
  const weeks = chartWeeks(range, [...realUsers.map((u) => u.created_at)].sort()[0], now);

  return {
    generatedAt: now.toISOString(), range, includeTests, testFlagAvailable, asset: { code: asset.code ?? "USDC", decimals },
    contracts: { total: contractItems.length, inRange: contractsInRange.length, v2: contractItems.filter((c) => c.version === "v2").length, v1: contractItems.filter((c) => c.version === "v1").length, estimated: contractItems.filter((c) => c.method === "date (estimated)").length, items: contractItems },
    tx: { payments: payments.length, deposits: deposits.length, rotations: items.filter((i) => i.kind === "rotation").length, approvalsMin, items },
    volume: { paidUnits: paid.toString(), depositedUnits: dep.toString(), totalUnits: (paid + dep).toString() },
    people: {
      users: realUsers.length, usersInRange: realUsers.filter((u) => inRange(u.created_at, start, now)).length,
      wallets: realWallets.length, walletsInRange: realWallets.filter((w) => inRange(str(w.created_at), start, now)).length,
      admins: adminIds.size, orgs: orgs.length, orgsInRange: orgs.filter((o) => inRange(str(o.created_at), start, now)).length, perOrg,
    },
    activity: { active7: active(7), active30: active(30), activeOrgs: touched.size },
    growth: { users: weeklyGrowth(realUsers.map((u) => u.created_at), now, weeks), orgs: weeklyGrowth(orgs.map((o) => str(o.created_at)), now, weeks), weeks },
  };
}
