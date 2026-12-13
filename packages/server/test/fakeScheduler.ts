import type { Scheduler } from '../src/game/scheduler';

interface Timer { id: number; due: number; fn: () => void }

/** Deterministic scheduler for tests: time only moves with `advance`. */
export class FakeScheduler implements Scheduler {
  now = 0;
  private timers: Timer[] = [];
  private nextId = 0;

  setTimeout(fn: () => void, ms: number): () => void {
    const timer: Timer = { id: this.nextId++, due: this.now + Math.max(0, ms), fn };
    this.timers.push(timer);
    return () => {
      this.timers = this.timers.filter((t) => t !== timer);
    };
  }

  /** Number of timers still waiting to fire. */
  get pending(): number {
    return this.timers.length;
  }

  /** Moves time forward, firing every timer due by then in order (including ones scheduled meanwhile). */
  advance(ms: number): void {
    const target = this.now + ms;
    for (;;) {
      const due = this.timers.filter((t) => t.due <= target).sort((a, b) => a.due - b.due || a.id - b.id)[0];
      if (!due) break;
      this.timers = this.timers.filter((t) => t !== due);
      this.now = due.due;
      due.fn();
    }
    this.now = target;
  }
}
