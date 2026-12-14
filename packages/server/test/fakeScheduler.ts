import type { Scheduler } from '../src/game/scheduler';

interface Timer { id: number; due: number; fn: () => void }

/** Deterministic scheduler for tests: time only moves with `advance`. */
export class FakeScheduler implements Scheduler {
  private time = 0;
  private timers: Timer[] = [];
  private nextId = 0;

  setTimeout(fn: () => void, ms: number): () => void {
    const timer: Timer = { id: this.nextId++, due: this.time + Math.max(0, ms), fn };
    this.timers.push(timer);
    return () => {
      this.timers = this.timers.filter((t) => t !== timer);
    };
  }

  now(): number {
    return this.time;
  }

  /** Number of timers still waiting to fire. */
  get pending(): number {
    return this.timers.length;
  }

  /** Moves time forward, firing every timer due by then in order (including ones scheduled meanwhile). */
  advance(ms: number): void {
    const target = this.time + ms;
    for (;;) {
      const due = this.timers.filter((t) => t.due <= target).sort((a, b) => a.due - b.due || a.id - b.id)[0];
      if (!due) break;
      this.timers = this.timers.filter((t) => t !== due);
      this.time = due.due;
      due.fn();
    }
    this.time = target;
  }
}
