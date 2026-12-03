import { describe, expect, it } from "vitest";
import { TtlCache } from "./ttlCache";

describe("TtlCache", () => {
  it("serves a value until it expires, then loads again", async () => {
    let t = 0, loads = 0;
    const c = new TtlCache<number>(30_000, () => t);
    const load = async () => ++loads;
    expect(await c.getOrLoad("k", load)).toBe(1);
    t = 29_999; expect(await c.getOrLoad("k", load)).toBe(1);
    t = 30_000; expect(await c.getOrLoad("k", load)).toBe(2);
    expect(loads).toBe(2);
  });
  it("concurrent callers share ONE load (no repeated chain calls)", async () => {
    let loads = 0;
    const c = new TtlCache<number>(1000);
    const load = async () => { loads++; await new Promise((r) => setTimeout(r, 10)); return 7; };
    expect(await Promise.all([c.getOrLoad("k", load), c.getOrLoad("k", load), c.getOrLoad("k", load)])).toEqual([7, 7, 7]);
    expect(loads).toBe(1);
  });
  it("does not cache a failure, and keeps keys apart", async () => {
    const c = new TtlCache<string>(1000);
    await expect(c.getOrLoad("a", async () => { throw new Error("rpc down"); })).rejects.toThrow();
    expect(await c.getOrLoad("a", async () => "ok")).toBe("ok");
    expect(await c.getOrLoad("b", async () => "other")).toBe("other");
  });
  it("is bounded: the oldest entry goes first", () => {
    const c = new TtlCache<number>(1000, () => 0, 2);
    c.set("a", 1); c.set("b", 2); c.set("c", 3);
    expect([c.get("a"), c.get("b"), c.get("c")]).toEqual([undefined, 2, 3]);
  });
});
