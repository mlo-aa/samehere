/**
 * Reads EVERY row of a query, one page at a time (PostgREST caps a single answer, and totals must never be computed from a cut-off list).
 * `page(from, to)` runs the same ordered query with `.range(from, to)`. The query must have a stable order (for example by id).
 */
export async function fetchAllRows<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
  size = 1000,
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += size) {
    const { data, error } = await page(from, from + size - 1);
    if (error) throw new Error(`Could not read all rows: ${error.message}`);
    const rows = data ?? [];
    out.push(...rows);
    if (rows.length < size) return out;
  }
}
