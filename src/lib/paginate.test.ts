import { describe, expect, it } from "vitest";
import { fetchAllRows } from "./paginate";

const source = (n: number) => Array.from({ length: n }, (_, i) => ({ id: i }));
const pager = (rows: { id: number }[]) => { const calls: [number, number][] = []; return { calls, page: async (a: number, b: number) => { calls.push([a, b]); return { data: rows.slice(a, b + 1), error: null }; } }; };

describe("fetchAllRows", () => {
  it("reads past 500 and past one page, in order", async () => {
    for (const n of [0, 1, 999, 1000, 1001, 2500]) {
      const p = pager(source(n));
      const rows = await fetchAllRows(p.page, 1000);
      expect(rows).toHaveLength(n);
      expect(rows.at(-1)?.id).toBe(n ? n - 1 : undefined);
    }
  });
  it("stops after a short page and asks again when the last page is exactly full", async () => {
    const p = pager(source(2000));
    await fetchAllRows(p.page, 1000);
    expect(p.calls).toEqual([[0, 999], [1000, 1999], [2000, 2999]]);
  });
  it("fails instead of returning a partial list", async () => {
    await expect(fetchAllRows(async () => ({ data: null, error: { message: "boom" } }))).rejects.toThrow(/boom/);
  });
});
