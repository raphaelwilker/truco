import {
  chooseAction,
  createMatch,
  filterEvent,
  IllegalActionError,
  isLegal,
  parseAction,
  reduce,
  SEATS,
  teamOf,
  viewFor,
  type Action,
  type GameEvent,
  type HandState,
  type MatchState,
  type Phase,
  type PlayerView,
  type Rng,
  type Seat,
  type Shuffler,
  type Team,
} from '@truco/engine';
import type { Ack, GameUpdate } from '@truco/protocol';
import { describeError, type Scheduler } from './scheduler';
import { ILLEGAL_MOVE, INVALID_ACTION, MATCH_NOT_RUNNING, MATCH_OVER, NOT_YOUR_SEAT } from '../messages';

/** Chooses a bot's action from its view (the engine's `chooseAction` by default). */
export type BotPolicy = (view: PlayerView, rng: Rng) => Action | null;

/** Delays of the automatic steps. */
export interface MatchTiming {
  /** Before a bot acts (turn, or a bet/eleven answer with no connected human on that team). */
  botDelayMs: number;
  /** Before a bot answers for a team that has a connected human, who may answer first. */
  partnerWaitMs: number;
  /** Between the end of a hand and the next deal. */
  nextHandDelayMs: number;
}

export interface RunnerOptions extends MatchTiming {
  shuffler: Shuffler;
  scheduler: Scheduler;
  botRng: Rng;
  isHuman(seat: Seat): boolean;
  isConnected(seat: Seat): boolean;
  emit(seat: Seat, update: GameUpdate): void;
  /** Injectable for tests. */
  chooseBotAction?: BotPolicy;
  /** Called once if an automatic step throws; the runner has already stopped itself. */
  onError?(error: unknown): void;
}

export type SubmitResult = Ack;

/** The next automatic step: a `nextHand`, or a bot acting for one of `seats`. */
type Plan = { kind: 'nextHand'; delay: number } | { kind: 'bot'; seats: Seat[]; delay: number };

/** Identifies a plan for one state version, so rescheduling the same plan keeps its running timer. */
function planKey(plan: Plan, version: number): string {
  const seats = plan.kind === 'bot' ? plan.seats.join(',') : '';
  return `${version}|${plan.kind}|${plan.delay}|${seats}`;
}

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
    const m = this.newMatch();
    this.state = m.state;
    this.pendingEvents = m.events;
  }

  /** Every deal goes through the injected shuffler. */
  private newMatch(): { state: MatchState; events: GameEvent[] } {
    return createMatch({ shuffler: this.opts.shuffler });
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
    const m = this.newMatch();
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

  /** A seat connected or disconnected: who answers for it may have changed, so the plan is recomputed. */
  connectionChanged(): void {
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
    const state = this.state;
    if (state.phase === 'matchOver') return null;
    if (state.phase === 'handOver') return { kind: 'nextHand', delay: this.opts.nextHandDelayMs };
    const hand = state.hand;
    if (!hand) return null;
    const answeringTeam = state.phase === 'elevenDecision' ? state.elevenTeam : (hand.pendingBet?.toTeam ?? null);
    if (answeringTeam !== null) return this.planTeamAnswer(hand, answeringTeam);
    if (state.phase !== 'inHand' || hand.result.status !== 'pending') return null;
    return this.planTurn(hand);
  }

  /** A bet or eleven decision waits on `team`: its bots answer, after `partnerWaitMs` if a teammate is human. */
  private planTeamAnswer(hand: HandState, team: Team): Plan | null {
    // Any seat of the team still in the hand may answer; a folded seat cannot.
    const seatsInHand = SEATS.filter((seat) => teamOf(seat) === team && !hand.folded[seat]);
    const botSeats = seatsInHand.filter((seat) => this.botControlled(seat) && this.viewFor(seat).legal.length > 0);
    if (botSeats.length === 0) return null;
    const humanCanAnswer = seatsInHand.some((seat) => !this.botControlled(seat));
    return { kind: 'bot', seats: botSeats, delay: humanCanAnswer ? this.opts.partnerWaitMs : this.opts.botDelayMs };
  }

  /** The seat to play is a bot (or a disconnected human): it plays after `botDelayMs`. */
  private planTurn(hand: HandState): Plan | null {
    if (!this.botControlled(hand.turn)) return null;
    return { kind: 'bot', seats: [hand.turn], delay: this.opts.botDelayMs };
  }

  /** Recomputes the next automatic step. An identical plan for the same state keeps its running timer. */
  private schedule(): void {
    if (this.stopped) return;
    const plan = this.plan();
    const key = plan ? planKey(plan, this.version) : null;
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
