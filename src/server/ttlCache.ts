// A tiny in-memory cache with a short life, for chain reads that every dashboard visit repeats (balance, team, proposal votes).
// One instance of the server has its own copy: it only removes repeated calls; it never decides anything about money.
export class TtlCache<V> {
  private readonly items = new Map<string, { value: V; expires: number }>();
  private readonly inflight = new Map<string, Promise<V>>();
  constructor(private readonly ttlMs: number, private readonly now: () => number = Date.now, private readonly max = 500) {}

  get(key: string): V | undefined {
    const hit = this.items.get(key);
    if (!hit) return undefined;
    if (hit.expires <= this.now()) { this.items.delete(key); return undefined; }
    return hit.value;
  }
  set(key: string, value: V): void {
    if (this.items.size >= this.max) this.items.delete(this.items.keys().next().value as string); // oldest first
    this.items.set(key, { value, expires: this.now() + this.ttlMs });
  }
  /** Cached value, or one load shared by every concurrent caller. A failed load is not cached. */
  async getOrLoad(key: string, load: () => Promise<V>): Promise<V> {
    const hit = this.get(key);
    if (hit !== undefined) return hit;
    const running = this.inflight.get(key);
    if (running) return running;
    const p = load().then((v) => { this.set(key, v); return v; }).finally(() => this.inflight.delete(key));
    this.inflight.set(key, p);
    return p;
  }
}
