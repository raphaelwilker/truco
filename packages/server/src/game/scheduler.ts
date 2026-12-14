/** Timer abstraction so the match can run on real time or on a fake clock in tests. */
export interface Scheduler {
  /** Runs `fn` after `ms`; returns a function that cancels it. */
  setTimeout(fn: () => void, ms: number): () => void;
  /** Current time in ms, on the same clock as `setTimeout`. */
  now(): number;
}

export const realScheduler: Scheduler = {
  setTimeout(fn, ms) {
    const handle = setTimeout(() => {
      try {
        fn();
      } catch (e) {
        // A timer error must never take the process (and every other room) down.
        console.error('realScheduler: timer callback failed:', describeError(e));
      }
    }, ms);
    return () => clearTimeout(handle);
  },
  now: () => Date.now(),
};

/** Error text for logs: message and stack only, never the thrown value's payload. */
export function describeError(e: unknown): string {
  return e instanceof Error ? (e.stack ?? `${e.name}: ${e.message}`) : `non-Error thrown (${typeof e})`;
}
