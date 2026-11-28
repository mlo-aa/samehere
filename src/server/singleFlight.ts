/**
 * Shares one in-flight run per key and reuses a fresh result for `minIntervalMs`. Several open screens that
 * poll every ~10 s therefore cost one RPC scan, not one per screen. (Per server instance.)
 */
export class SingleFlight<T> {
  private running = new Map<string, Promise<T>>();
  private last = new Map<string, { at: number; value: T }>();
  constructor(private minIntervalMs: number, private now: () => number = Date.now) {}

  async run(key: string, fn: () => Promise<T>, opts: { force?: boolean } = {}): Promise<{ value: T; cached: boolean }> {
    const inflight = this.running.get(key);
    if (inflight) return { value: await inflight, cached: true };
    const last = this.last.get(key);
    if (!opts.force && last && this.now() - last.at < this.minIntervalMs) return { value: last.value, cached: true };
    const p = fn().then((value) => { this.last.set(key, { at: this.now(), value }); return value; })
      .finally(() => { this.running.delete(key); });
    this.running.set(key, p);
    return { value: await p, cached: false };
  }
}
