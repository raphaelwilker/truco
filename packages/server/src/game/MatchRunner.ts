import {
  chooseAction,
  createMatch,
  filterEvent,
  IllegalActionError,
  isLegal,
  parseAction,
  reduce,
  viewFor,
  type Action,
  type GameEvent,
  type MatchState,
  type Phase,
  type PlayerView,
  type Rng,
  type Seat,
  type Shuffler,
  type Team,
} from '@truco/engine';
import type { Ack } from '@truco/protocol';
import { describeError, type Scheduler } from './scheduler';
import { ILLEGAL_MOVE, INVALID_ACTION, MATCH_NOT_RUNNING, MATCH_OVER, NOT_YOUR_SEAT } from '../messages';

export interface RunnerOptions {
  shuffler: Shuffler;
  scheduler: Scheduler;
  botRng: Rng;
  botDelayMs: number;
  partnerWaitMs: number;
  nextHandDelayMs: number;
  isHuman(seat: Seat): boolean;
  isConnected(seat: Seat): boolean;
  emit(seat: Seat, update: { view: PlayerView; events: GameEvent[] }): void;
  /** Bot policy (defaults to the engine's `chooseAction`); injectable for tests. */
  chooseBotAction?: (view: PlayerView, rng: Rng) => Action | null;
  /** Called once if an automatic step throws; the runner has already stopped itself. */
  onError?(error: unknown): void;
}

export type SubmitResult = Ack;

const SEATS: Seat[] = [0, 1, 2, 3];
/** createMatch needs a seed, but every deal goes through the injected shuffler, so its value is never used. */
const UNUSED_SEED = 0;

/** The next automatic step: a `nextHand`, or a bot acting for one of `seats`. */
type Plan = { kind: 'nextHand'; delay: number } | { kind: 'bot'; seats: Seat[]; delay: number };

/**
 * One match on the server. Owns the engine state, validates player input, runs the bots (for empty seats and
 * disconnected humans) and sends each seat only its own view (`viewFor` + `filterEvent`).
 */
export class MatchRunner {
  private state: MatchState;
  private pendingEvents: GameEvent[];
  private started = false;
  private stopped = false;
  /** Incremented on every state change, so a plan computed for an older state is never kept. */
  private version = 0;
  private cancelTimer: (() => void) | null = null;
  private planKey: string | null = null;

  constructor(private readonly opts: RunnerOptions) {
    const m = createMatch({ seed: UNUSED_SEED, shuffler: opts.shuffler });
    this.state = m.state;
    this.pendingEvents = m.events;
  }

  get phase(): Phase {
    return this.state.phase;
  }

  /** Emits the first hand to everyone and starts the automatic steps. Only the first call does anything. */
  start(): void {
    if (this.started || this.stopped) return;
    this.started = true;
    const events = this.pendingEvents;
    this.pendingEvents = [];
    this.schedule();
    this.broadcast(events);
  }

  /** New match in the same seats (scores back to 0); emits the new hand to everyone. */
  restart(): void {
    if (this.stopped) return;
    this.started = true;
    const m = createMatch({ seed: UNUSED_SEED, shuffler: this.opts.shuffler });
    this.state = m.state;
    this.pendingEvents = [];
    this.version++;
    this.schedule();
    this.broadcast(m.events);
  }

  /** Cancels every pending timer; the runner refuses input from then on. */
  stop(): void {
    this.stopped = true;
    this.clearTimer();
  }

  isStopped(): boolean {
    return this.stopped;
  }

  viewFor(seat: Seat): PlayerView {
    return viewFor(this.state, seat);
  }

  /** Validates untrusted input from `seat` and applies it. */
  submit(seat: Seat, raw: unknown): SubmitResult {
    if (this.stopped || !this.started) return { ok: false, reason: MATCH_NOT_RUNNING };
    if (this.state.phase === 'matchOver') return { ok: false, reason: MATCH_OVER };
    const action = parseAction(raw);
    if (!action) return { ok: false, reason: INVALID_ACTION };
    if (action.seat !== seat) return { ok: false, reason: NOT_YOUR_SEAT };
    if (!isLegal(this.viewFor(seat).legal, action)) return { ok: false, reason: ILLEGAL_MOVE };
    return this.apply(action) ? { ok: true } : { ok: false, reason: ILLEGAL_MOVE };
  }

  /** A seat connected or disconnected: who answers for it may have changed. */
  connectionChanged(_seat: Seat): void {
    if (this.stopped || !this.started) return;
    this.schedule();
  }

  private apply(action: Action): boolean {
    if (this.stopped) return false;
    let r: { state: MatchState; events: GameEvent[] };
    try {
      r = reduce(this.state, action, { shuffler: this.opts.shuffler });
    } catch (e) {
      if (e instanceof IllegalActionError) return false;
      throw e;
    }
    this.state = r.state;
    this.version++;
    // Schedule first: whatever an emit does, the next automatic step is already queued.
    this.schedule();
    this.broadcast(r.events);
    return true;
  }

  private broadcast(events: GameEvent[]): void {
    for (const seat of SEATS) {
      const update = { view: viewFor(this.state, seat), events: events.map((e) => filterEvent(e, seat)) };
      try {
        this.opts.emit(seat, update);
      } catch (e) {
        console.error(`MatchRunner: emit to seat ${seat} failed`, e);
      }
    }
  }

  private botControlled(seat: Seat): boolean {
    return !this.opts.isHuman(seat) || !this.opts.isConnected(seat);
  }

  /** What should happen next on its own, if anything. */
  private plan(): Plan | null {
    const s = this.state;
    if (s.phase === 'matchOver') return null;
    if (s.phase === 'handOver') return { kind: 'nextHand', delay: this.opts.nextHandDelayMs };
    const hand = s.hand;
    if (!hand) return null;
    let team: Team | null = null;
    if (s.phase === 'elevenDecision') team = s.elevenTeam;
    else if (hand.pendingBet) team = hand.pendingBet.toTeam;
    if (team !== null) {
      // Any seat of the team still in the hand may answer; a folded seat cannot.
      const inHand = SEATS.filter((x) => x % 2 === team && !hand.folded[x]);
      const bots = inHand.filter((x) => this.botControlled(x) && viewFor(s, x).legal.length > 0);
      if (bots.length === 0) return null;
      const humanPresent = inHand.some((x) => !this.botControlled(x));
      return { kind: 'bot', seats: bots, delay: humanPresent ? this.opts.partnerWaitMs : this.opts.botDelayMs };
    }
    if (s.phase !== 'inHand' || hand.result.status !== 'pending') return null;
    if (!this.botControlled(hand.turn)) return null;
    return { kind: 'bot', seats: [hand.turn], delay: this.opts.botDelayMs };
  }

  /** Recomputes the next automatic step. An identical plan for the same state keeps its running timer. */
  private schedule(): void {
    if (this.stopped) return;
    const plan = this.plan();
    const key = plan ? `${this.version}|${plan.kind}|${plan.delay}|${plan.kind === 'bot' ? plan.seats.join(',') : ''}` : null;
    if (key !== null && key === this.planKey && this.cancelTimer) return;
    this.clearTimer();
    if (!plan) return;
    this.planKey = key;
    this.cancelTimer = this.opts.scheduler.setTimeout(() => {
      this.cancelTimer = null;
      this.planKey = null;
      try {
        if (plan.kind === 'nextHand') this.apply({ type: 'nextHand' });
        else this.botStep(plan.seats);
      } catch (e) {
        this.fail(e);
      }
    }, plan.delay);
  }

  /** An automatic step threw: stop this match only (logged without payloads) and tell the owner. */
  private fail(e: unknown): void {
    console.error('MatchRunner: automatic step failed; stopping this match:', describeError(e));
    this.stop();
    try {
      this.opts.onError?.(e);
    } catch (err) {
      console.error('MatchRunner: onError failed:', describeError(err));
    }
  }

  private botStep(seats: Seat[]): void {
    const choose = this.opts.chooseBotAction ?? chooseAction;
    for (const seat of seats) {
      const view = viewFor(this.state, seat);
      const action = choose(view, this.opts.botRng);
      if (action && isLegal(view.legal, action) && this.apply(action)) return;
    }
    console.error('MatchRunner: no bot could act; no further automatic step scheduled');
  }

  private clearTimer(): void {
    this.cancelTimer?.();
    this.cancelTimer = null;
    this.planKey = null;
  }
}
