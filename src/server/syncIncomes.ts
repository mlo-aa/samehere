// Income sync: reads the token transfers that arrived at the treasury vault (computed from token balance
// differences, see ChainReader.listIncomingTransfers) and stores each one exactly once.
import type { ChainReader, IncomingTransfer, TreasuryRef } from "@/chain/port";
import { parseUnits } from "@/domain/money";

export interface NewIncome {
  chainSignature: string;
  amountUnits: string;
  fromAddress: string | null;
  blockTime: Date | null;
}

/** Idempotent storage keyed by (org, chain signature): the database has a unique constraint on it. */
export interface IncomeStore {
  /** Newest income already stored for the org, so the next sync only looks at what is newer. */
  latestSignature(orgId: string): Promise<string | null>;
  /** Inserts what is new and ignores what already exists. Returns how many rows were really inserted. */
  insertNew(orgId: string, rows: NewIncome[]): Promise<number>;
}

export interface SyncResult { fetched: number; inserted: number; pages: number }

export interface SyncOptions { pageSize?: number; maxPages?: number }

/** Thrown instead of storing a partial history: skipping the OLDEST transfers would lose incomes silently. */
export class SyncTooLargeError extends Error {
  constructor(readonly maxPages: number) {
    super(`The treasury has more incoming transfers than one sync can read (${maxPages} pages). Nothing was stored.`);
    this.name = "SyncTooLargeError";
  }
}

export async function syncIncomes(
  reader: ChainReader, store: IncomeStore, org: { id: string; treasury: TreasuryRef }, opts: SyncOptions = {},
): Promise<SyncResult> {
  const pageSize = opts.pageSize ?? 100;
  const maxPages = opts.maxPages ?? 50;
  const until = (await store.latestSignature(org.id)) ?? undefined;

  const found: IncomingTransfer[] = []; // newest first, as the reader returns them
  let before: string | undefined;
  let pages = 0;
  for (;;) {
    if (pages >= maxPages) throw new SyncTooLargeError(maxPages); // never store a partial, newest-only history
    const page = await reader.listIncomingTransfers(org.treasury, { untilSignature: until, beforeSignature: before, limit: pageSize });
    pages++;
    found.push(...page);
    if (page.length < pageSize) break;
    before = page[page.length - 1].signature;
  }

  const rows: NewIncome[] = [];
  for (const t of [...found].reverse()) { // oldest first, so detection order follows chain order
    if (parseUnits(t.amountUnits) <= 0n) continue;
    rows.push({
      chainSignature: t.signature, amountUnits: t.amountUnits, fromAddress: t.fromAddress,
      blockTime: t.blockTime === null ? null : new Date(t.blockTime * 1000),
    });
  }
  const inserted = rows.length ? await store.insertNew(org.id, rows) : 0;
  return { fetched: found.length, inserted, pages };
}

/** In-memory store: models the unique key. Used by tests and by scripts. */
export class MemoryIncomeStore implements IncomeStore {
  private rows = new Map<string, (NewIncome & { orgId: string; seq: number })[]>();
  private seq = 0;
  async latestSignature(orgId: string) {
    const list = this.rows.get(orgId) ?? [];
    if (!list.length) return null;
    const newest = [...list].sort((a, b) => (b.blockTime?.getTime() ?? 0) - (a.blockTime?.getTime() ?? 0) || b.seq - a.seq)[0];
    return newest.chainSignature;
  }
  async insertNew(orgId: string, rows: NewIncome[]) {
    const list = this.rows.get(orgId) ?? [];
    let n = 0;
    for (const r of rows) {
      if (list.some((x) => x.chainSignature === r.chainSignature)) continue;
      list.push({ ...r, orgId, seq: ++this.seq });
      n++;
    }
    this.rows.set(orgId, list);
    return n;
  }
  all(orgId: string) { return [...(this.rows.get(orgId) ?? [])]; }
}

/** Postgres store (service role): relies on unique (org_id, chain_signature) + ON CONFLICT DO NOTHING. */
export interface IncomesTable {
  from(table: "incomes"): {
    select(cols: string): {
      eq(col: string, v: string): { order(col: string, o: { ascending: boolean; nullsFirst?: boolean }): { limit(n: number): PromiseLike<{ data: { chain_signature: string }[] | null; error: { message: string } | null }> } };
    };
    upsert(rows: Record<string, unknown>[], o: { onConflict: string; ignoreDuplicates: boolean }): { select(cols: string): PromiseLike<{ data: unknown[] | null; error: { message: string } | null }> };
  };
}

export function supabaseIncomeStore(db: IncomesTable): IncomeStore {
  return {
    async latestSignature(orgId) {
      const { data, error } = await db.from("incomes").select("chain_signature").eq("org_id", orgId)
        .order("block_time", { ascending: false, nullsFirst: false }).limit(1);
      if (error) throw new Error(error.message);
      return data?.[0]?.chain_signature ?? null;
    },
    async insertNew(orgId, rows) {
      const { data, error } = await db.from("incomes")
        .upsert(rows.map((r) => ({
          org_id: orgId, chain_signature: r.chainSignature, amount_units: r.amountUnits, from_address: r.fromAddress,
          block_time: r.blockTime ? r.blockTime.toISOString() : null,
        })), { onConflict: "org_id,chain_signature", ignoreDuplicates: true })
        .select("id");
      if (error) throw new Error(error.message);
      return data?.length ?? 0;
    },
  };
}
