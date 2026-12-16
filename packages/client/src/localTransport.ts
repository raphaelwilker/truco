import {
  chooseAction,
  createMatch,
  filterEvent,
  isLegal,
  manilhaSuitsIn,
  mulberry32,
  partnerOf,
  reduce,
  viewFor,
  type Action,
  type GameEvent,
  type MatchState,
  type Rng,
  type Seat,
  type Suit,
  type Team,
} from '@truco/engine';
import { MATCH_CLOSED, type GameTransport, type GameUpdate, type SendResult } from './transport';
import { isHandInProgress } from './handPhase';

export interface LocalTransportOptions {
  seed: number;
  humanSeat?: Seat;
  botDelayMs?: number;
  initialScores?: [number, number];
  nextHandDelayMs?: number;
}

const SEATS: Seat[] = [0, 1, 2, 3];

/** Engine + bots running in the browser. Seat `humanSeat` is the human; every other seat is a bot. */
export class LocalTransport implements GameTransport {
  private state: MatchState;
  private started = false;
  private stopped = false;
  private startEvents: GameEvent[];
  private listeners: Array<(u: GameUpdate) => void> = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly humanSeat: Seat;
  private readonly botDelayMs: number;
  private readonly nextHandDelayMs: number;
  private readonly botRng: Rng;

  constructor(opts: LocalTransportOptions) {
    this.humanSeat = opts.humanSeat ?? 0;
    this.botDelayMs = opts.botDelayMs ?? 700;
    this.nextHandDelayMs = opts.nextHandDelayMs ?? 1800;
    this.botRng = mulberry32((opts.seed ^ 0x9e3779b9) >>> 0);
    const m = createMatch({ seed: opts.seed, initialScores: opts.initialScores });
    this.state = m.state;
    this.startEvents = m.events;
  }

  onUpdate(cb: (u: GameUpdate) => void): void {
    this.listeners.push(cb);
  }

  stop(): void {
    this.stopped = true;
    this.clearTimer();
    this.listeners = [];
  }

  start(): void {
    this.started = true;
    const events = this.startEvents;
    this.startEvents = [];
    this.schedule();
    this.deliver(events);
  }

  /**
   * Suits of the manilhas the human's partner (a bot) holds in the hand being played, for its signals; [] when no
   * hand is in progress or on a mão de ferro (nobody sees their cards).
   */
  partnerManilhas(): Suit[] {
    const { phase, hand } = this.state;
    if (!this.started || this.stopped || !hand || hand.special === 'iron') return [];
    if (!isHandInProgress(phase)) return [];
    return manilhaSuitsIn(hand.hands[partnerOf(this.humanSeat)] ?? [], hand.vira);
  }

  send(action: Action): Promise<SendResult> {
    if (this.stopped) return Promise.resolve({ ok: false, reason: MATCH_CLOSED });
    const mine = viewFor(this.state, this.humanSeat).legal;
    // `nextHand` is the transport's own step, never the human's (isLegal would accept it at hand over).
    if (action.type === 'nextHand' || !isLegal(mine, action)) {
      console.debug('LocalTransport: ignoring illegal action', action);
      return Promise.resolve({ ok: false, reason: 'ação ilegal' });
    }
    // Applied synchronously: the update is delivered before the promise resolves.
    this.apply(action);
    return Promise.resolve({ ok: true });
  }

  private apply(action: Action): void {
    if (this.stopped) return;
    const r = reduce(this.state, action);
    this.state = r.state;
    // Schedule first: whatever a listener does, the next bot step / nextHand is already queued.
    this.schedule();
    this.deliver(r.events);
  }

  private deliver(events: GameEvent[]): void {
    const update: GameUpdate = {
      view: viewFor(this.state, this.humanSeat),
      events: events.map((e) => filterEvent(e, this.humanSeat)),
    };
    for (const cb of [...this.listeners]) {
      try {
        cb(update);
      } catch (e) {
        console.error('LocalTransport listener failed', e);
      }
    }
  }

  private clearTimer(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }

  private isHumanTeam(team: Team): boolean {
    return team === this.humanSeat % 2;
  }

  private humanFolded(): boolean {
    return this.state.hand?.folded[this.humanSeat] ?? false;
  }

  /** Works out the next bot (or automatic nextHand) step, if any, and schedules it. */
  private schedule(): void {
    this.clearTimer();
    const s = this.state;
    if (s.phase === 'matchOver') return;
    if (s.phase === 'handOver') {
      this.timer = setTimeout(() => this.apply({ type: 'nextHand' }), this.nextHandDelayMs);
      return;
    }
    let team: Team | null = null;
    let seats: Seat[];
    if (s.phase === 'elevenDecision') team = s.elevenTeam;
    else if (s.hand?.pendingBet) team = s.hand.pendingBet.toTeam;
    if (team !== null) {
      // The human answers for their own team unless they have folded; then the partner (a bot) does.
      if (this.isHumanTeam(team) && !this.humanFolded()) return;
      seats = SEATS.filter((x) => x % 2 === team && x !== this.humanSeat);
    } else {
      const turn = s.hand?.turn;
      if (turn === undefined || turn === this.humanSeat || s.hand?.result.status !== 'pending') return;
      seats = [turn];
    }
    this.timer = setTimeout(() => this.botStep(seats), this.botDelayMs);
  }

  private botStep(seats: Seat[]): void {
    this.timer = null;
    for (const seat of seats) {
      const action = chooseAction(viewFor(this.state, seat), this.botRng);
      if (action) {
        this.apply(action);
        return;
      }
    }
    console.error('LocalTransport: no bot can act; the game is stuck (no further bot step scheduled)');
  }
}
