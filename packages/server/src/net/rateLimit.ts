/**
 * Counts events per key inside a sliding time window (e.g. messages per socket per second, failed joins per IP per
 * minute). Timestamps older than the window are dropped whenever a key is read or written, and by `prune()`.
 */
export class SlidingWindowCounter {
  private readonly times = new Map<string, number[]>();

  constructor(private readonly windowMs: number, private readonly now: () => number) {}

  /** Events for `key` still inside the window. */
  count(key: string): number {
    return this.keep(key).length;
  }

  /** Records one event for `key` now. */
  record(key: string): void {
    this.times.set(key, [...this.keep(key), this.now()]);
  }

  /** Records an event only while `key` is under `limit`; returns whether it was recorded. */
  tryRecord(key: string, limit: number): boolean {
    if (this.count(key) >= limit) return false;
    this.record(key);
    return true;
  }

  /** Forgets one key. */
  delete(key: string): void {
    this.times.delete(key);
  }

  /** Drops expired timestamps for every key and forgets keys left empty. */
  prune(): void {
    for (const key of [...this.times.keys()]) this.keep(key);
  }

  private keep(key: string): number[] {
    const now = this.now();
    const kept = (this.times.get(key) ?? []).filter((t) => now - t < this.windowMs);
    if (kept.length === 0) this.times.delete(key);
    else this.times.set(key, kept);
    return kept;
  }
}
