import { describe, expect, it } from "vitest";
import { withRetry } from "./common";

describe("withRetry", () => {
  it("retries 429s and then succeeds", async () => {
    let n = 0;
    const v = await withRetry(async () => { if (++n < 3) throw new Error("429 Too Many Requests"); return "ok"; }, 5, 1);
    expect(v).toBe("ok");
    expect(n).toBe(3);
  });
  it("gives up after the last try", async () => {
    let n = 0;
    await expect(withRetry(async () => { n++; throw new Error("429 Too Many Requests"); }, 3, 1)).rejects.toThrow(/429/);
    expect(n).toBe(3);
  });
  it("does not retry other errors", async () => {
    let n = 0;
    await expect(withRetry(async () => { n++; throw new Error("boom"); }, 5, 1)).rejects.toThrow("boom");
    expect(n).toBe(1);
  });
});
