/**
 * The time limit of one game state (`version`): it starts the first time it is asked for and is kept until the state
 * changes, so recomputing the plan (a reconnection, say) never extends it. A limit of 0 turns it off.
 */
export class TurnDeadline {
  private current: { version: number; at: number } | null = null;

  constructor(private readonly limitMs: number) {}

  get enabled(): boolean {
    return this.limitMs > 0;
  }

  /** Time left for `version` at `now` (0 once it has passed). */
  remainingMs(version: number, now: number): number {
    if (this.current?.version !== version) this.current = { version, at: now + this.limitMs };
    return Math.max(0, this.current.at - now);
  }

  /** The next query starts a full limit, even for the same version. */
  restart(): void {
    this.current = null;
  }
}
