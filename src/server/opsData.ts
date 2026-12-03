// Reads for the Ops & Finance dashboard and the export. Aggregates run here, on the server: one balance read, one team read and at
// most MAX_VOTE_READS proposal reads per visit (each cached for a few seconds), never one chain call per row of history.
import type { ChainReader, ProposalState, TreasuryRef } from "@/chain/port";
import { approvalQueue, missingSigners, monthlyFlows, summarize, windowStart, type Dated } from "@/domain/opsDashboard";
import { fetchAllRows } from "@/lib/paginate";
import type { ExpenseStatus } from "@/domain/expense";
import type { OrgContext } from "./context";
import { treasuryOf } from "./context";
import { TtlCache } from "./ttlCache";

export const MONTHS = 6;
export const MAX_QUEUE = 50;
export const MAX_VOTE_READS = 12;

const balanceCache = new TtlCache<string>(30_000);
const teamCache = new TtlCache<string[]>(30_000);
const voteCache = new TtlCache<ProposalState>(20_000);

export interface QueueItem {
  id: string; concept: string; amountUnits: string; requester: string; status: ExpenseStatus; createdAt: Date;
  daysWaiting: number; stale: boolean;
  /** Names (or short wallets) of the admins who have not signed yet. null = could not be read from the chain. */
  missing: string[] | null;
  approvals: number | null; threshold: number | null;
}

export interface DashboardData {
  balanceUnits: string | null;                      // null = the chain could not be read
  flows: ReturnType<typeof monthlyFlows> | null;
  summary: ReturnType<typeof summarize> | null;
  queue: QueueItem[];
  queueTruncated: boolean;
}

const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));
const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

export async function loadDashboard(ctx: OrgContext, reader: ChainReader, now = new Date()): Promise<DashboardData> {
  const { supabase, org } = ctx;
  const t: TreasuryRef = treasuryOf(org);
  const since = windowStart(now, MONTHS).toISOString();

  const [balance, team, incomes, paid, pending, members] = await Promise.all([
    balanceCache.getOrLoad(org.id, () => reader.getTreasuryBalance(t)).catch(() => null),
    teamCache.getOrLoad(org.id, async () => (await reader.getTreasuryConfig(org.multisig_ref)).members).catch(() => null),
    // detected_at is never earlier than block_time, so this is a safe superset of the window; the exact month is decided below
    fetchAllRows((from, to) => supabase.from("incomes").select("amount_units, block_time, detected_at").eq("org_id", org.id).gte("detected_at", since).order("id").range(from, to)),
    fetchAllRows((from, to) => supabase.from("proposals").select("verified_at, expenses!inner(amount_units, org_id, status)").eq("expenses.org_id", org.id).eq("expenses.status", "pagado").gte("verified_at", since).order("id").range(from, to)),
    supabase.from("expenses").select("id, concept, amount_units, status, created_at, requester:members!requester_id(display_name), proposals(chain_ref)").eq("org_id", org.id).in("status", ["solicitado", "propuesto", "aprobado"]).order("created_at", { ascending: true }).limit(MAX_QUEUE + 1),
    supabase.from("members").select("wallet, display_name").eq("org_id", org.id),
  ]);

  const incomeRows: Dated[] = incomes.map((r) => ({ amountUnits: r.amount_units as string, at: new Date((r.block_time ?? r.detected_at) as string) }));
  const paidRows: Dated[] = paid.flatMap((r) => (r.verified_at ? [{ amountUnits: (one(r.expenses as never) as unknown as { amount_units: string }).amount_units, at: new Date(r.verified_at as string) }] : []));
  const flows = balance === null ? null : monthlyFlows({ incomes: incomeRows, paid: paidRows, balanceNow: BigInt(balance), now, months: MONTHS });

  const names = new Map(((members.data ?? []) as { wallet: string | null; display_name: string }[]).filter((m) => m.wallet).map((m) => [m.wallet as string, m.display_name]));
  const who = (w: string) => names.get(w) ?? short(w);
  const raw = (pending.data ?? []) as unknown as { id: string; concept: string; amount_units: string; status: ExpenseStatus; created_at: string; requester: unknown; proposals: unknown }[];
  const truncated = raw.length > MAX_QUEUE;
  const base = approvalQueue(raw.slice(0, MAX_QUEUE).map((e) => ({
    id: e.id, concept: e.concept, amountUnits: e.amount_units, status: e.status, createdAt: new Date(e.created_at),
    requester: (one(e.requester as never) as { display_name: string } | null)?.display_name ?? "—", chainRef: (one(e.proposals as never) as { chain_ref: string } | null)?.chain_ref ?? null,
  })), now);

  // Votes: only for requests that already have an on-chain proposal, capped, in parallel, each read cached for a few seconds.
  const withProposal = base.filter((r) => r.chainRef).slice(0, MAX_VOTE_READS);
  const states = new Map<string, ProposalState | null>();
  await Promise.all(withProposal.map(async (r) => {
    states.set(r.id, await voteCache.getOrLoad(`${org.id}:${r.chainRef}`, () => reader.getProposalState(t, { chainRef: r.chainRef as string })).catch(() => null));
  }));

  const queue: QueueItem[] = base.map((r) => {
    const st = states.get(r.id) ?? null;
    const needsVotes = r.status === "propuesto" || r.status === "aprobado";
    const missing = !needsVotes ? [] : st && team ? missingSigners(team, st.approvals, st.rejections).map(who) : null;
    return { id: r.id, concept: r.concept as string, amountUnits: r.amountUnits, requester: r.requester as string, status: r.status as ExpenseStatus, createdAt: r.createdAt, daysWaiting: r.daysWaiting, stale: r.stale, missing, approvals: st ? st.approvals.length : needsVotes ? null : 0, threshold: st ? st.threshold : null };
  });
  return { balanceUnits: balance, flows, summary: flows && balance !== null ? summarize(flows, BigInt(balance)) : null, queue, queueTruncated: truncated };
}
