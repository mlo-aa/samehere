// Numbers for the Ops & Finance dashboard. Pure TS, BigInt only (CLAUDE.md rule 5), no chain or database imports.
// Months are UTC calendar months ("2026-12"), so the same data gives the same answer on the server and in a test.

export interface Dated { amountUnits: string; at: Date }
export interface MonthFlow { month: string; inflow: bigint; outflow: bigint; net: bigint; endBalance: bigint }

export const monthKey = (d: Date): string => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;

/** The last `n` month keys ending at `now`'s month, oldest first. */
export function lastMonths(now: Date, n: number): string[] {
  const out: string[] = [];
  for (let i = n - 1; i >= 0; i--) out.push(monthKey(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1))));
  return out;
}

/** First instant (UTC) of the oldest of the last `n` months: the lower bound for the queries. */
export const windowStart = (now: Date, n: number): Date => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (n - 1), 1));

/**
 * Monthly inflow (deposits) and outflow (payments verified as Paid) for the last `n` months, plus the balance at the end of each
 * month, rebuilt BACKWARDS from today's real balance: end(m) = balance now - everything that happened after m. Rows outside the
 * window are ignored (they cannot change the rebuilt balances inside it).
 */
export function monthlyFlows(i: { incomes: readonly Dated[]; paid: readonly Dated[]; balanceNow: bigint; now: Date; months?: number }): MonthFlow[] {
  const months = lastMonths(i.now, i.months ?? 6);
  const inflow = new Map(months.map((m) => [m, 0n]));
  const outflow = new Map(months.map((m) => [m, 0n]));
  for (const r of i.incomes) { const k = monthKey(r.at); if (inflow.has(k)) inflow.set(k, inflow.get(k)! + BigInt(r.amountUnits)); }
  for (const r of i.paid) { const k = monthKey(r.at); if (outflow.has(k)) outflow.set(k, outflow.get(k)! + BigInt(r.amountUnits)); }
  const rows: MonthFlow[] = [];
  let end = i.balanceNow;
  for (let idx = months.length - 1; idx >= 0; idx--) {
    const m = months[idx];
    const net = inflow.get(m)! - outflow.get(m)!;
    rows.unshift({ month: m, inflow: inflow.get(m)!, outflow: outflow.get(m)!, net, endBalance: end });
    end -= net; // the balance at the end of the PREVIOUS month
  }
  return rows;
}

export interface Summary {
  thisMonth: MonthFlow;
  previousMonth: MonthFlow | null;
  /** Average monthly outflow over the last full months that have data (up to 3). 0n when nothing was ever paid. */
  avgMonthlySpend: bigint;
  /** Months the balance lasts at that pace, with one decimal (tenths). null = no spending yet (no runway to compute). */
  runwayTenths: bigint | null;
}

/** The headline figures. `rows` must come from monthlyFlows (oldest first, last = current month). */
export function summarize(rows: readonly MonthFlow[], balanceNow: bigint): Summary {
  const thisMonth = rows[rows.length - 1];
  const previousMonth = rows.length > 1 ? rows[rows.length - 2] : null;
  // The current month is incomplete: the average uses the last 3 COMPLETE months, skipping leading months with no payments at all
  // (an organization that started 2 months ago must not be averaged over 3).
  const complete = rows.slice(0, -1).slice(-3);
  const firstWithSpend = complete.findIndex((r) => r.outflow > 0n);
  const used = firstWithSpend < 0 ? [] : complete.slice(firstWithSpend);
  const avg = used.length ? used.reduce((a, r) => a + r.outflow, 0n) / BigInt(used.length) : thisMonth.outflow;
  const runwayTenths = avg > 0n && balanceNow > 0n ? (balanceNow * 10n) / avg : avg > 0n ? 0n : null;
  return { thisMonth, previousMonth, avgMonthlySpend: avg, runwayTenths };
}

/** Whole days between two instants (never negative). */
export const daysBetween = (from: Date, to: Date): number => Math.max(0, Math.floor((to.getTime() - from.getTime()) / 86_400_000));
export const STALE_AFTER_DAYS = 3;
export const isStale = (days: number): boolean => days > STALE_AFTER_DAYS;

export interface PendingRow { id: string; createdAt: Date; amountUnits: string; [k: string]: unknown }
/** The approval queue, oldest first, with how long each has been waiting and whether it deserves the "slow" badge. */
export function approvalQueue<T extends PendingRow>(rows: readonly T[], now: Date): (T & { daysWaiting: number; stale: boolean })[] {
  return [...rows]
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id))
    .map((r) => { const daysWaiting = daysBetween(r.createdAt, now); return { ...r, daysWaiting, stale: isStale(daysWaiting) }; });
}

/** Which members still have to sign: everyone on the chain who has neither approved nor rejected. */
export function missingSigners(members: readonly string[], approvals: readonly string[], rejections: readonly string[]): string[] {
  const done = new Set([...approvals, ...rejections]);
  return members.filter((m) => !done.has(m));
}
