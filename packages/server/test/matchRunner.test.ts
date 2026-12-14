import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  chooseAction,
  createDeck,
  HAND_SIZE,
  manilhasNaMao,
  mulberry32,
  partnerOf,
  SEAT_COUNT,
  SEATS,
  teamOf,
  seededShuffler,
  type Action,
  type Card,
  type PlayerView,
  type Rng,
  type Seat,
  type Special,
  type Suit,
  type Team,
} from '@truco/engine';
import type { GameUpdate } from '@truco/protocol';
import { MatchRunner, type BotPolicy } from '../src/game/MatchRunner';
import { realScheduler } from '../src/game/scheduler';
import { FakeScheduler } from './fakeScheduler';
import { sequenceShuffler } from './helpers';

const BOT_DELAY = 100;
const PARTNER_WAIT = 10000;
const NEXT_HAND = 500;
const TURN_TIMEOUT = 30_000;
/** Long enough that anything automatic would have happened. */
const FOREVER_MS = 1_000_000;
/** A whole match where the human only plays when the time limit runs out. */
const MATCH_WITH_TIMEOUTS_MAX_MS = 100_000_000;
/** With every seat played by bots, this seed reaches a mão de onze for team 0 within the first match. */
const ELEVEN_FOR_TEAM0_SEED = 4;

type Emitted = { seat: Seat; update: GameUpdate };

interface SetupOptions {
  humans?: Seat[];
  disconnected?: Seat[];
  seed?: number;
  /** Off (0) unless a test turns it on, so connected humans may wait forever as before. */
  turnTimeoutMs?: number;
  chooseBotAction?: BotPolicy;
  onError?: (e: unknown) => void;
  /** Off (0) unless a test turns it on, so no extra timers show up in `pending`. */
  botSignalSpacingMs?: number;
}

type SentSignal = { to: Seat; from: Seat; suit: Suit; at: number };

function setup(opts: SetupOptions = {}) {
  const humans = new Set<Seat>(opts.humans ?? []);
  const connected: Record<Seat, boolean> = { 0: true, 1: true, 2: true, 3: true };
  for (const s of opts.disconnected ?? []) connected[s] = false;
  const sched = new FakeScheduler();
  const emits: Emitted[] = [];
  const decks: Card[][] = [];
  const signals: SentSignal[] = [];
  const shuffler = sequenceShuffler(opts.seed ?? 7, (deck) => decks.push(deck));
  const runner = new MatchRunner({
    shuffler,
    scheduler: sched,
    botRng: mulberry32((opts.seed ?? 7) + 1000),
    botDelayMs: BOT_DELAY,
    partnerWaitMs: PARTNER_WAIT,
    nextHandDelayMs: NEXT_HAND,
    turnTimeoutMs: opts.turnTimeoutMs ?? 0,
    botSignalSpacingMs: opts.botSignalSpacingMs ?? 0,
    signal: (to, from, suit) => signals.push({ to, from, suit, at: sched.now() }),
    isHuman: (s) => humans.has(s),
    isConnected: (s) => connected[s],
    emit: (seat, update) => emits.push({ seat, update }),
    chooseBotAction: opts.chooseBotAction,
    onError: opts.onError,
  });
  const setConnected = (s: Seat, v: boolean) => {
    connected[s] = v;
    runner.connectionChanged();
  };
  /** Advances in small steps until `pred` holds (or fails after `maxMs`). */
  const runUntil = (pred: () => boolean, maxMs = 2_000_000, step = 50) => {
    for (let t = 0; t < maxMs; t += step) {
      if (pred()) return;
      sched.advance(step);
    }
    throw new Error('runUntil: condition never reached');
  };
  return { runner, sched, emits, decks, signals, shuffler, setConnected, runUntil };
}

type Ctx = ReturnType<typeof setup>;

const snapshot = (r: MatchRunner) => JSON.stringify(SEATS.map((s) => r.viewFor(s)));
const firstPlay = (v: PlayerView): Action => {
  const a = v.legal.find((x) => x.type === 'play' || x.type === 'playBlind');
  if (!a) throw new Error(`seat ${v.seat} has no play`);
  return a;
};
const allEvents = (emits: Emitted[], seat: Seat = 0) =>
  emits.filter((e) => e.seat === seat).flatMap((e) => e.update.events);

afterEach(() => {
  vi.restoreAllMocks();
});

describe('MatchRunner: start', () => {
  it('start emite handStarted aos 4 assentos, cada um vendo so a propria mao', () => {
    const { runner, emits } = setup({ humans: [0, 1, 2, 3] });
    runner.start();
    expect(emits.map((e) => e.seat).sort()).toEqual([0, 1, 2, 3]);
    for (const { seat, update } of emits) {
      const hs = update.events[0];
      expect(hs?.type).toBe('handStarted');
      if (hs?.type !== 'handStarted') throw new Error();
      SEATS.forEach((t) => {
        if (t === seat) expect(hs.hands[t]).toHaveLength(3);
        else expect(hs.hands[t]).toBeNull();
      });
      expect(update.view.seat).toBe(seat);
    }
    expect(runner.phase).toBe('inHand');
  });
});

describe('MatchRunner: submit rejeita', () => {
  it('acao de outro assento, nextHand, lixo, fora da vez e clique duplo', () => {
    const { runner, emits } = setup({ humans: [0, 1, 2, 3] });
    runner.start();
    emits.length = 0;
    const before = snapshot(runner);
    const v0 = runner.viewFor(0);
    expect(v0.turn).toBe(0);
    const play0 = firstPlay(v0);
    const v1 = runner.viewFor(1);
    const own1 = v1.hands[1]![0]!;

    const bad: Array<[Seat, unknown]> = [
      [1, play0], // acao do assento 0 enviada pelo assento 1
      [0, { type: 'nextHand' }],
      [0, 42],
      [0, null],
      [0, 'play'],
      [0, { ...play0, extra: true }],
      [1, { type: 'play', seat: 1, card: own1 }], // fora da vez
      [1, { type: 'requestBet', seat: 1 }], // fora da vez
      [0, { type: 'respondBet', seat: 0, response: 'accept' }], // nao ha aposta
      [0, { type: 'play', seat: 0, card: own1 }], // carta que nao e sua
    ];
    for (const [seat, raw] of bad) {
      const r = runner.submit(seat, raw);
      expect(r.ok).toBe(false);
      if (r.ok) throw new Error();
      expect(r.reason.length).toBeGreaterThan(0);
    }
    expect(snapshot(runner)).toBe(before);
    expect(emits).toHaveLength(0);

    expect(runner.submit(0, play0)).toEqual({ ok: true });
    expect(emits).toHaveLength(4);
    const after = snapshot(runner);
    expect(runner.submit(0, play0).ok).toBe(false); // clique duplo
    expect(snapshot(runner)).toBe(after);
    expect(emits).toHaveLength(4);
  });
});

/** Every card object found anywhere inside `x`. */
function cardsIn(x: unknown, out: Card[] = []): Card[] {
  if (Array.isArray(x)) {
    for (const y of x) cardsIn(y, out);
  } else if (typeof x === 'object' && x !== null) {
    const o = x as Record<string, unknown>;
    if (typeof o.rank === 'string' && typeof o.suit === 'string') out.push({ rank: o.rank, suit: o.suit } as Card);
    for (const v of Object.values(o)) cardsIn(v, out);
  }
  return out;
}
const key = (c: Card) => `${c.rank}-${c.suit}`;

interface LeakStats {
  updates: number;
  elevenHands: number;
  ironHands: number;
  folds: number;
}

/**
 * Checks every new emit against the ground truth from the shuffler (never from the messages): a seat may only receive
 * the vira, cards already played in the current hand, its own hand (not on an iron hand) and, on an eleven hand of
 * its team, its partner's. Call the returned function after each step.
 */
function createLeakChecker(seed: number, emits: Emitted[], decks: Card[][], stats: LeakStats): () => void {
  const played: Record<Seat, Set<string>> = { 0: new Set(), 1: new Set(), 2: new Set(), 3: new Set() };
  const flags = Object.fromEntries(SEATS.map((s) => [s, { special: 'none', elevenTeam: null }])) as Record<
    Seat,
    { special: Special; elevenTeam: Team | null }
  >;
  let checked = 0;
  return () => {
    for (; checked < emits.length; checked++) {
      const { seat, update } = emits[checked]!;
      stats.updates++;
      // dealHand gives seat s the slice [s * HAND_SIZE, (s + 1) * HAND_SIZE); the vira follows the dealt cards.
      const deck = decks[decks.length - 1]!;
      const dealt = SEATS.map((s) => deck.slice(s * HAND_SIZE, (s + 1) * HAND_SIZE));
      const vira = deck[SEAT_COUNT * HAND_SIZE]!;
      for (const e of update.events) {
        if (e.type === 'handStarted') {
          played[seat].clear();
          flags[seat] = { special: e.special, elevenTeam: e.elevenTeam };
          if (seat === 0 && e.special === 'eleven') stats.elevenHands++;
          if (seat === 0 && e.special === 'iron') stats.ironHands++;
        }
        if (e.type === 'cardPlayed') played[seat].add(key(e.card));
        if (e.type === 'folded' && seat === 0) stats.folds++;
      }
      const { special, elevenTeam } = flags[seat];
      const seesPartner = special === 'eleven' && elevenTeam === teamOf(seat);
      const allowed = new Set<string>([key(vira), ...played[seat]]);
      if (special !== 'iron') dealt[seat]!.forEach((c) => allowed.add(key(c)));
      if (seesPartner) dealt[partnerOf(seat)]!.forEach((c) => allowed.add(key(c)));
      // Deep scan of the whole message.
      for (const c of cardsIn(update)) {
        if (!allowed.has(key(c))) {
          throw new Error(`seed ${seed}: seat ${seat} received card ${key(c)} (${special}) in ${JSON.stringify(update)}`);
        }
      }
      // Structural checks.
      SEATS.forEach((t) => {
        const visible = special !== 'iron' && (t === seat || (seesPartner && t === partnerOf(seat)));
        if (!visible) expect(update.view.hands[t]).toBeNull();
        for (const e of update.events) {
          if (e.type === 'handStarted' && !visible) expect(e.hands[t]).toBeNull();
        }
      });
      for (const a of update.view.legal) if ('seat' in a) expect(a.seat).toBe(seat);
      expect(update.view.seat).toBe(seat);
    }
  };
}

/** Humans in `humans` act from their legal actions (sometimes folding); bots run on the fake clock until matchOver. */
function playHumansUntilMatchOver(
  runner: MatchRunner,
  sched: FakeScheduler,
  humans: Seat[],
  rng: Rng,
  afterStep: () => void,
): void {
  let guard = 0;
  while (runner.phase !== 'matchOver') {
    if (guard++ > 50000) throw new Error('match did not end');
    let acted = false;
    for (const s of humans) {
      const v = runner.viewFor(s);
      const fold = v.legal.find((a) => a.type === 'fold');
      const action: Action | null = fold && rng() < 0.02 ? fold : chooseAction(v, rng);
      if (action) {
        expect(runner.submit(s, action)).toEqual({ ok: true });
        acted = true;
        break;
      }
    }
    if (!acted) sched.advance(BOT_DELAY);
    afterStep();
  }
}

describe('MatchRunner: nenhuma carta alheia vaza', () => {
  it('partidas inteiras (humanos 0 e 2, bots 1 e 3): so cartas permitidas em cada emit', () => {
    const stats: LeakStats = { updates: 0, elevenHands: 0, ironHands: 0, folds: 0 };
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 10]) {
      const humans: Seat[] = [0, 2];
      const { runner, sched, emits, decks } = setup({ humans, seed });
      const check = createLeakChecker(seed, emits, decks, stats);

      runner.start();
      check();
      playHumansUntilMatchOver(runner, sched, humans, mulberry32(seed + 99), check);

      // The shuffler (cryptographic in production) deals every hand, never the engine's seeded fallback.
      const started = allEvents(emits).filter((e) => e.type === 'handStarted').length;
      expect(decks.length).toBe(started);
      for (const s of SEATS) expect(allEvents(emits, s).some((e) => e.type === 'matchEnded')).toBe(true);
    }
    expect(stats.elevenHands).toBeGreaterThan(0);
    expect(stats.folds).toBeGreaterThan(0);
    expect(stats.updates).toBeGreaterThan(1000);
    expect(stats.ironHands).toBeGreaterThan(0); // seed 10 reaches 11 x 11 (mão de ferro)
    console.info(`leak test: ${stats.updates} updates, ${stats.elevenHands} eleven hands, ${stats.ironHands} iron hands, ${stats.folds} folds`);
  });
});

describe('MatchRunner: queda de conexao', () => {
  it('humano desconectado: bot joga sua vez apos botDelayMs; ao voltar o humano joga', () => {
    const { runner, sched, emits, setConnected, runUntil } = setup({ humans: [1] });
    runner.start();
    sched.advance(BOT_DELAY); // bot 0 joga
    expect(runner.viewFor(1).turn).toBe(1);
    const n = emits.length;
    sched.advance(100_000); // humano conectado: ninguem joga por ele
    expect(emits.length).toBe(n);

    setConnected(1, false);
    sched.advance(BOT_DELAY - 1);
    expect(emits.length).toBe(n);
    sched.advance(1);
    expect(emits.slice(n).some((e) => e.update.events.some((ev) => ev.type === 'cardPlayed' && ev.seat === 1))).toBe(true);

    setConnected(1, true);
    runUntil(() => {
      const v = runner.viewFor(1);
      return v.turn === 1 && v.pendingBet === null;
    });
    const m = emits.length;
    sched.advance(100_000);
    expect(emits.length).toBe(m);
    expect(runner.submit(1, firstPlay(runner.viewFor(1)))).toEqual({ ok: true });
  });

  it('cair durante a propria vez reagenda o bot; reconectar antes cancela', () => {
    const { runner, sched, emits, setConnected } = setup({ humans: [1] });
    runner.start();
    sched.advance(BOT_DELAY);
    const n = emits.length;
    setConnected(1, false);
    sched.advance(BOT_DELAY - 10);
    setConnected(1, true); // voltou antes do bot agir
    sched.advance(100_000);
    expect(emits.length).toBe(n);
    expect(sched.pending).toBe(0);
  });
});

/** Seat 0 plays, then seat 1 (human) asks for truco: the bet goes to team 0. */
function trucoToTeam0({ runner }: Pick<Ctx, 'runner'>) {
  runner.start();
  expect(runner.viewFor(0).turn).toBe(0);
  expect(runner.submit(0, firstPlay(runner.viewFor(0)))).toEqual({ ok: true });
  expect(runner.viewFor(1).turn).toBe(1);
  expect(runner.submit(1, { type: 'requestBet', seat: 1 })).toEqual({ ok: true });
  expect(runner.viewFor(0).pendingBet).toEqual({ requester: 1, toTeam: 0, proposed: 3 });
}
const answeredBy2 = (v: PlayerView) => v.pendingBet === null || v.pendingBet.requester === 2;

describe('MatchRunner: resposta de truco', () => {
  it('humano conectado no 0 e bot no 2: bot so responde aos partnerWaitMs', () => {
    const ctx = setup({ humans: [0, 1] });
    trucoToTeam0(ctx);
    const n = ctx.emits.length;
    ctx.sched.advance(PARTNER_WAIT - 1);
    expect(ctx.emits.length).toBe(n);
    expect(ctx.runner.viewFor(0).pendingBet?.requester).toBe(1);
    ctx.sched.advance(1);
    expect(ctx.emits.length).toBeGreaterThan(n);
    expect(answeredBy2(ctx.runner.viewFor(0))).toBe(true);
  });

  it('humano do 0 responde antes: o bot nao responde', () => {
    const ctx = setup({ humans: [0, 1] });
    trucoToTeam0(ctx);
    ctx.sched.advance(5000);
    expect(ctx.runner.submit(0, { type: 'respondBet', seat: 0, response: 'accept' })).toEqual({ ok: true });
    const n = ctx.emits.length;
    ctx.sched.advance(100_000); // vez do humano 1: nada acontece
    expect(ctx.emits.length).toBe(n);
    expect(ctx.sched.pending).toBe(0);
    expect(ctx.runner.viewFor(0).stake).toBe(3);
  });

  it('conexao de outro assento mudando nao reinicia a espera', () => {
    const ctx = setup({ humans: [0, 1] });
    trucoToTeam0(ctx);
    ctx.sched.advance(5000);
    ctx.setConnected(1, false); // outra dupla
    const n = ctx.emits.length;
    ctx.sched.advance(PARTNER_WAIT - 5000 - 1);
    expect(ctx.emits.length).toBe(n);
    ctx.sched.advance(1);
    expect(answeredBy2(ctx.runner.viewFor(0))).toBe(true);
  });

  it('humano da dupla cai durante a espera: bot responde apos botDelayMs', () => {
    const ctx = setup({ humans: [0, 1] });
    trucoToTeam0(ctx);
    ctx.sched.advance(5000);
    ctx.setConnected(0, false);
    const n = ctx.emits.length;
    ctx.sched.advance(BOT_DELAY - 1);
    expect(ctx.emits.length).toBe(n);
    ctx.sched.advance(1);
    expect(ctx.emits.length).toBeGreaterThan(n);
    expect(ctx.runner.viewFor(0).pendingBet?.requester === 1).toBe(false);
  });

  it('dois humanos na dupla: a segunda resposta volta ok:false', () => {
    const ctx = setup({ humans: [0, 1, 2] });
    trucoToTeam0(ctx);
    expect(ctx.runner.submit(0, { type: 'respondBet', seat: 0, response: 'accept' })).toEqual({ ok: true });
    const n = ctx.emits.length;
    const before = snapshot(ctx.runner);
    const r = ctx.runner.submit(2, { type: 'respondBet', seat: 2, response: 'accept' });
    expect(r.ok).toBe(false);
    expect(snapshot(ctx.runner)).toBe(before);
    expect(ctx.emits.length).toBe(n);
  });

  it('dupla sem humano: bot responde apos botDelayMs', () => {
    const { runner, sched, emits } = setup({ humans: [1] });
    runner.start();
    sched.advance(BOT_DELAY); // bot 0 joga
    expect(runner.submit(1, { type: 'requestBet', seat: 1 })).toEqual({ ok: true });
    const n = emits.length;
    sched.advance(BOT_DELAY - 1);
    expect(emits.length).toBe(n);
    sched.advance(1);
    expect(emits.length).toBeGreaterThan(n);
    expect(runner.viewFor(0).pendingBet?.requester === 1).toBe(false);
  });

  it('dupla com humano desconectado: bot responde apos botDelayMs', () => {
    const { runner, sched, emits } = setup({ humans: [0, 1], disconnected: [0] });
    runner.start();
    sched.advance(BOT_DELAY); // bot joga pelo 0
    expect(runner.submit(1, { type: 'requestBet', seat: 1 })).toEqual({ ok: true });
    const n = emits.length;
    sched.advance(BOT_DELAY - 1);
    expect(emits.length).toBe(n);
    sched.advance(1);
    expect(runner.viewFor(0).pendingBet?.requester === 1).toBe(false);
  });

  it('humano que correu nao conta: parceiro bot responde apos botDelayMs', () => {
    const { runner, sched, emits } = setup({ humans: [0, 1] });
    runner.start();
    expect(runner.submit(0, { type: 'fold', seat: 0 })).toEqual({ ok: true });
    expect(runner.viewFor(1).turn).toBe(1);
    expect(runner.submit(1, { type: 'requestBet', seat: 1 })).toEqual({ ok: true });
    expect(runner.submit(0, { type: 'respondBet', seat: 0, response: 'accept' }).ok).toBe(false);
    const n = emits.length;
    sched.advance(BOT_DELAY - 1);
    expect(emits.length).toBe(n);
    sched.advance(1);
    expect(answeredBy2(runner.viewFor(0))).toBe(true);
  });
});

/** The seats the bot acted for after their time ran out, in order (one update per action, as seen by seat 0). */
const timedOutSeats = (emits: Emitted[]): Seat[] =>
  emits.flatMap((e) => (e.seat === 0 && e.update.timedOutSeat !== undefined ? [e.update.timedOutSeat] : []));

/** Nothing happens for `ms - 1`; at `ms` the bot acts once for `seat`, marked as timed out. */
function expectQuietThenTimeout({ sched, emits }: Pick<Ctx, 'sched' | 'emits'>, ms: number, seat: Seat): void {
  const n = emits.length;
  const before = timedOutSeats(emits).length;
  sched.advance(ms - 1);
  expect(emits.length).toBe(n);
  sched.advance(1);
  expect(timedOutSeats(emits).slice(before)).toEqual([seat]);
}

describe('MatchRunner: tempo limite da vez', () => {
  it('humano conectado parado: aos turnTimeoutMs o bot joga uma vez por ele, com a marca timedOutSeat', () => {
    const { runner, sched, emits } = setup({ humans: [0], turnTimeoutMs: TURN_TIMEOUT });
    runner.start();
    expect(runner.viewFor(0).turn).toBe(0);
    const n = emits.length;
    expectQuietThenTimeout({ sched, emits }, TURN_TIMEOUT, 0);
    const late = emits.slice(n);
    expect(late.map((e) => e.update.timedOutSeat)).toEqual([0, 0, 0, 0]);
    expect(late.some((e) => e.update.events.some((ev) => 'seat' in ev && ev.seat === 0))).toBe(true);
    expect(runner.viewFor(0).turn).not.toBe(0);

    const m = emits.length;
    sched.advance(BOT_DELAY); // os bots seguem no ritmo normal, sem a marca
    expect(emits.length).toBeGreaterThan(m);
    expect(emits.slice(m).every((e) => e.update.timedOutSeat === undefined)).toBe(true);
  });

  it('humano age antes do prazo: nada automatico; o proximo humano ganha prazo cheio', () => {
    const { runner, sched, emits } = setup({ humans: [0, 1], turnTimeoutMs: TURN_TIMEOUT });
    runner.start();
    sched.advance(TURN_TIMEOUT - 1);
    expect(runner.submit(0, firstPlay(runner.viewFor(0)))).toEqual({ ok: true });
    expect(runner.viewFor(1).turn).toBe(1);
    expectQuietThenTimeout({ sched, emits }, TURN_TIMEOUT, 1);
  });

  it('conexao de outro assento mudando nao reinicia o prazo', () => {
    const { runner, sched, emits, setConnected } = setup({ humans: [0, 1], turnTimeoutMs: TURN_TIMEOUT });
    runner.start();
    sched.advance(TURN_TIMEOUT / 2);
    setConnected(1, false);
    setConnected(1, true);
    expectQuietThenTimeout({ sched, emits }, TURN_TIMEOUT / 2, 0);
  });

  it('cair e voltar durante a propria vez nao renova o prazo', () => {
    const { runner, sched, emits, setConnected } = setup({ humans: [0], turnTimeoutMs: TURN_TIMEOUT });
    runner.start();
    sched.advance(TURN_TIMEOUT - 2 * BOT_DELAY);
    setConnected(0, false);
    sched.advance(BOT_DELAY / 2); // volta antes de o bot jogar por ele
    setConnected(0, true);
    expectQuietThenTimeout({ sched, emits }, BOT_DELAY + BOT_DELAY / 2, 0);
  });

  it('bot sem jogada no fim do prazo: registra e abre novo prazo, sem laco', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { runner, sched, emits } = setup({ humans: [0], turnTimeoutMs: TURN_TIMEOUT, chooseBotAction: () => null });
    runner.start();
    const n = emits.length;
    sched.advance(TURN_TIMEOUT);
    expect(emits.length).toBe(n);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(sched.pending).toBe(1);
    sched.advance(TURN_TIMEOUT - 1);
    expect(spy).toHaveBeenCalledTimes(1);
    sched.advance(1);
    expect(spy).toHaveBeenCalledTimes(2);
    expect(runner.submit(0, firstPlay(runner.viewFor(0)))).toEqual({ ok: true });
  });

  it('humano desconectado segue com o bot apos botDelayMs, sem a marca', () => {
    const { runner, sched, emits } = setup({ humans: [0], disconnected: [0], turnTimeoutMs: TURN_TIMEOUT });
    runner.start();
    sched.advance(BOT_DELAY);
    expect(runner.viewFor(0).turn).not.toBe(0);
    expect(timedOutSeats(emits)).toEqual([]);
  });

  it('turnTimeoutMs 0 desliga: o humano conectado pode esperar sem limite', () => {
    const { runner, sched, emits } = setup({ humans: [0], turnTimeoutMs: 0 });
    runner.start();
    const n = emits.length;
    sched.advance(FOREVER_MS);
    expect(emits.length).toBe(n);
    expect(sched.pending).toBe(0);
  });

  it('truco para dupla so de humanos: aos turnTimeoutMs o bot responde pelo assento seguinte ao que pediu', () => {
    const { runner, sched, emits } = setup({ humans: [0, 1, 2], turnTimeoutMs: TURN_TIMEOUT });
    trucoToTeam0({ runner });
    expectQuietThenTimeout({ sched, emits }, TURN_TIMEOUT, 2);
    expect(answeredBy2(runner.viewFor(0))).toBe(true);
  });

  it('parceiro cai e volta durante o prazo do truco: o prazo da dupla nao e renovado', () => {
    const { runner, sched, emits, setConnected } = setup({ humans: [0, 1, 2], turnTimeoutMs: TURN_TIMEOUT });
    trucoToTeam0({ runner });
    const remaining = 2 * BOT_DELAY;
    sched.advance(TURN_TIMEOUT - remaining);
    setConnected(2, false); // o bot do 2 so responderia aos partnerWaitMs
    sched.advance(remaining / 2);
    setConnected(2, true);
    expectQuietThenTimeout({ sched, emits }, remaining / 2, 2);
  });

  it('humano responde o truco antes do prazo: o prazo da dupla e cancelado', () => {
    const { runner, sched, emits } = setup({ humans: [0, 1, 2], turnTimeoutMs: TURN_TIMEOUT });
    trucoToTeam0({ runner });
    sched.advance(TURN_TIMEOUT - 1);
    expect(runner.submit(0, { type: 'respondBet', seat: 0, response: 'accept' })).toEqual({ ok: true });
    expect(runner.viewFor(1).turn).toBe(1);
    expectQuietThenTimeout({ sched, emits }, TURN_TIMEOUT, 1); // so o prazo novo do humano 1, na vez dele
  });

  it('truco pedido na propria vez nao abre prazo para quem pediu enquanto a resposta pende', () => {
    const { runner, sched, emits } = setup({ humans: [0, 1, 2], turnTimeoutMs: TURN_TIMEOUT });
    runner.start();
    expect(runner.submit(0, firstPlay(runner.viewFor(0)))).toEqual({ ok: true });
    sched.advance(TURN_TIMEOUT - 1); // o humano 1 pede truco no limite do seu prazo
    expect(runner.submit(1, { type: 'requestBet', seat: 1 })).toEqual({ ok: true });
    expectQuietThenTimeout({ sched, emits }, TURN_TIMEOUT, 2); // a dupla 0 responde, nao o 1
  });

  it('nenhum timer pendente apos matchOver', () => {
    const { runner, sched, runUntil } = setup({ humans: [0], turnTimeoutMs: TURN_TIMEOUT });
    runner.start();
    runUntil(() => runner.phase === 'matchOver', MATCH_WITH_TIMEOUTS_MAX_MS, BOT_DELAY);
    expect(sched.pending).toBe(0);
  });

  it('restart com prazo ativo: o prazo antigo e cancelado', () => {
    const { runner, sched, emits } = setup({ humans: [0], turnTimeoutMs: TURN_TIMEOUT });
    runner.start();
    expect(sched.pending).toBe(1);
    sched.advance(TURN_TIMEOUT - 1);
    runner.restart();
    expect(sched.pending).toBe(1);
    expect(runner.viewFor(0).turn).toBe(0); // a nova mao tambem comeca pelo humano
    expectQuietThenTimeout({ sched, emits }, TURN_TIMEOUT, 0); // o prazo antigo nao dispara; o novo e cheio
  });

  it('dupla com humano e bot: o parceiro bot ainda responde aos partnerWaitMs', () => {
    const { runner, sched, emits } = setup({ humans: [0, 1], turnTimeoutMs: TURN_TIMEOUT });
    trucoToTeam0({ runner });
    const n = emits.length;
    sched.advance(PARTNER_WAIT - 1);
    expect(emits.length).toBe(n);
    sched.advance(1);
    expect(answeredBy2(runner.viewFor(0))).toBe(true);
    expect(timedOutSeats(emits)).toEqual([]);
  });

  it('mao de onze para dupla de humanos conectados: aos turnTimeoutMs o bot decide por ela', () => {
    const { runner, sched, emits, setConnected, runUntil } = setup({
      humans: [0, 2],
      disconnected: [0, 2],
      turnTimeoutMs: TURN_TIMEOUT,
      seed: ELEVEN_FOR_TEAM0_SEED,
    });
    runner.start();
    runUntil(() => runner.phase === 'elevenDecision' && runner.viewFor(0).legal.length > 0);
    setConnected(0, true);
    setConnected(2, true);
    expectQuietThenTimeout({ sched, emits }, TURN_TIMEOUT, 0);
    expect(runner.phase).not.toBe('elevenDecision');
  });
});

describe('MatchRunner: restart, fim e stop', () => {
  it('restart zera placar e emite nova mao a todos', () => {
    const { runner, sched, emits, runUntil } = setup();
    runner.start();
    runUntil(() => {
      const v = runner.viewFor(0);
      return v.scores[0] + v.scores[1] > 0;
    });
    emits.length = 0;
    runner.restart();
    expect(emits.map((e) => e.seat).sort()).toEqual([0, 1, 2, 3]);
    for (const { update } of emits) {
      const hs = update.events[0];
      expect(hs?.type).toBe('handStarted');
      if (hs?.type !== 'handStarted') throw new Error();
      expect(hs.scores).toEqual([0, 0]);
      expect(update.view.scores).toEqual([0, 0]);
      expect(update.view.phase).toBe('inHand');
    }
    expect(runner.phase).toBe('inHand');
    expect(sched.pending).toBe(1);
    sched.advance(BOT_DELAY);
    expect(emits.length).toBe(8); // os bots seguem jogando
  });

  it('fim da partida: phase matchOver, sem timers; restart recomeca', () => {
    const { runner, sched, emits, runUntil } = setup();
    runner.start();
    runUntil(() => runner.phase === 'matchOver', 10_000_000, 100);
    expect(sched.pending).toBe(0);
    const n = emits.length;
    sched.advance(FOREVER_MS);
    expect(emits.length).toBe(n);
    for (const s of SEATS) expect(allEvents(emits, s).some((e) => e.type === 'matchEnded')).toBe(true);
    expect(runner.submit(0, { type: 'play', seat: 0, card: { rank: '3', suit: 'clubs' } }).ok).toBe(false);
    runner.restart();
    expect(runner.phase).toBe('inHand');
    expect(runner.viewFor(0).scores).toEqual([0, 0]);
  });

  it('stop cancela os timers pendentes e recusa acoes', () => {
    const { runner, sched, emits } = setup({ humans: [1] });
    runner.start();
    expect(sched.pending).toBe(1);
    runner.stop();
    expect(sched.pending).toBe(0);
    const n = emits.length;
    sched.advance(FOREVER_MS);
    expect(emits.length).toBe(n);
    expect(runner.submit(0, firstPlay(runner.viewFor(0))).ok).toBe(false);
  });

  it('emit que lanca nao impede os outros assentos', () => {
    const sched = new FakeScheduler();
    const got: Seat[] = [];
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const runner = new MatchRunner({
      shuffler: seededShuffler(3),
      scheduler: sched,
      botRng: mulberry32(4),
      botDelayMs: BOT_DELAY,
      partnerWaitMs: PARTNER_WAIT,
      nextHandDelayMs: NEXT_HAND,
      turnTimeoutMs: 0,
      botSignalSpacingMs: 0,
      signal: () => undefined,
      isHuman: () => true,
      isConnected: () => true,
      emit: (seat) => {
        if (seat === 1) throw new Error('socket quebrado');
        got.push(seat);
      },
    });
    runner.start();
    expect(got).toEqual([0, 2, 3]);
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });
});

describe('MatchRunner: erro num passo automatico', () => {
  it('erro do bot e capturado: loga, para so este runner e avisa onError', () => {
    const errors: unknown[] = [];
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { runner, sched, emits } = setup({
      humans: [],
      chooseBotAction: () => {
        throw new Error('boom');
      },
      onError: (e) => errors.push(e),
    });
    runner.start();
    expect(() => sched.advance(10_000)).not.toThrow();
    expect(errors).toHaveLength(1);
    expect(runner.isStopped()).toBe(true);
    expect(sched.pending).toBe(0);
    const before = emits.length;
    sched.advance(10_000);
    expect(emits.length).toBe(before);
    expect(runner.submit(0, { type: 'requestBet', seat: 0 }).ok).toBe(false);
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe('realScheduler', () => {
  it('erro dentro do timer e logado e nao derruba o processo', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    let after = false;
    realScheduler.setTimeout(() => {
      throw new Error('timer boom');
    }, 1);
    realScheduler.setTimeout(() => {
      after = true;
    }, 5);
    await new Promise((r) => setTimeout(r, 30));
    expect(after).toBe(true);
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe('MatchRunner: handInProgress', () => {
  it('falso antes de start, verdadeiro durante a mao, falso em handOver, matchOver e depois de stop', () => {
    const { runner, runUntil } = setup({ humans: [] });
    expect(runner.handInProgress).toBe(false);
    runner.start();
    expect(runner.handInProgress).toBe(true);
    runUntil(() => runner.phase === 'handOver', 1_000_000, 10);
    expect(runner.handInProgress).toBe(false);
    runUntil(() => runner.phase === 'inHand', 1_000_000, 10);
    expect(runner.handInProgress).toBe(true);
    runUntil(() => runner.phase === 'matchOver', MATCH_WITH_TIMEOUTS_MAX_MS);
    expect(runner.handInProgress).toBe(false);
    const other = setup({ humans: [0] }).runner;
    other.start();
    other.stop();
    expect(other.handInProgress).toBe(false);
  });

  it('verdadeiro na decisao da mao de onze', () => {
    const { runner, runUntil } = setup({ humans: [], seed: ELEVEN_FOR_TEAM0_SEED });
    runner.start();
    runUntil(() => runner.phase === 'elevenDecision', MATCH_WITH_TIMEOUTS_MAX_MS, 10);
    expect(runner.handInProgress).toBe(true);
  });
});

const SIGNAL_SPACING = 1200;
/** With a human at seat 0 who only plays when the time limit runs out, this seed reaches a mão de ferro. */
const IRON_HAND_SEED = 3;
const IRON_TURN_TIMEOUT = 1000;

/** Cards dealt to `seat` and the vira, from a deck as the shuffler returned it (engine deal order). */
const dealtTo = (deck: Card[], seat: Seat) => ({
  hand: deck.slice(seat * HAND_SIZE, (seat + 1) * HAND_SIZE),
  vira: deck[SEAT_COUNT * HAND_SIZE]!,
});

/** First seed whose first deal gives `seat` at least `min` manilhas. */
function seedWithManilhas(seat: Seat, min: number): number {
  for (let seed = 1; ; seed++) {
    const decks: Card[][] = [];
    sequenceShuffler(seed, (d) => decks.push(d))(createDeck());
    const { hand, vira } = dealtTo(decks[0]!, seat);
    if (manilhasNaMao(hand, vira).length >= min) return seed;
  }
}

describe('MatchRunner: bot parceiro sinaliza', () => {
  it('bot parceiro de humano conectado sinaliza suas manilhas, espacadas; adversarios nao recebem nada', () => {
    const seed = seedWithManilhas(2, 2);
    const { runner, sched, decks, signals } = setup({ humans: [0], seed, botSignalSpacingMs: SIGNAL_SPACING });
    runner.start();
    const { hand, vira } = dealtTo(decks[0]!, 2);
    const suits = manilhasNaMao(hand, vira);
    sched.advance(SIGNAL_SPACING * (suits.length + 1));
    expect(runner.handInProgress).toBe(true);
    expect(signals).toEqual(suits.map((suit, i) => ({ to: 0, from: 2, suit, at: SIGNAL_SPACING * (i + 1) })));
  });

  it('mao de ferro: nenhum sinal', () => {
    const { runner, sched, decks, signals, emits } = setup({
      humans: [0],
      seed: IRON_HAND_SEED,
      turnTimeoutMs: IRON_TURN_TIMEOUT,
      botSignalSpacingMs: SIGNAL_SPACING,
    });
    runner.start();
    let ironDeck: Card[] | null = null;
    let ironStart = 0;
    let ironEnd = 0;
    let seen = 0;
    while (runner.phase !== 'matchOver') {
      sched.advance(10);
      for (const { seat, update } of emits.slice(seen)) {
        if (seat !== 0) continue;
        for (const e of update.events) {
          if (e.type !== 'handStarted') continue;
          if (ironDeck && !ironEnd) ironEnd = sched.now();
          if (e.special === 'iron') {
            ironDeck = decks[decks.length - 1]!;
            ironStart = sched.now();
          }
        }
      }
      seen = emits.length;
    }
    expect(ironDeck).not.toBeNull();
    const { hand, vira } = dealtTo(ironDeck!, 2);
    expect(manilhasNaMao(hand, vira).length).toBeGreaterThan(0);
    const end = ironEnd || Infinity;
    expect(signals.filter((s) => s.at > ironStart && s.at <= end)).toEqual([]);
    expect(signals.length).toBeGreaterThan(0);
  });

  it('humano caido (bot temporario) sinaliza ao parceiro humano; se volta antes do envio, nada sai', () => {
    const seed = seedWithManilhas(0, 1);
    const first = setup({ humans: [0, 2], disconnected: [0], seed, botSignalSpacingMs: SIGNAL_SPACING });
    first.runner.start();
    const { hand, vira } = dealtTo(first.decks[0]!, 0);
    first.sched.advance(SIGNAL_SPACING);
    expect(first.signals[0]).toEqual({ to: 2, from: 0, suit: manilhasNaMao(hand, vira)[0], at: SIGNAL_SPACING });

    const back = setup({ humans: [0, 2], disconnected: [0], seed, botSignalSpacingMs: SIGNAL_SPACING });
    back.runner.start();
    back.sched.advance(SIGNAL_SPACING - 1);
    back.setConnected(0, true);
    back.sched.advance(10 * SIGNAL_SPACING);
    expect(back.signals).toEqual([]);
  });

  it('a mao termina antes do envio: os sinais pendentes sao cancelados', () => {
    const seed = seedWithManilhas(2, 1);
    const longSpacing = FOREVER_MS;
    const { runner, sched, signals, runUntil } = setup({
      humans: [0],
      seed,
      turnTimeoutMs: IRON_TURN_TIMEOUT,
      botSignalSpacingMs: longSpacing,
    });
    runner.start();
    expect(sched.pending).toBeGreaterThan(1);
    runUntil(() => runner.phase === 'handOver', FOREVER_MS, 10);
    // Only the next deal is left; no signal of the hand that ended.
    expect(sched.pending).toBe(1);
    expect(signals).toEqual([]);
  });

  it('parceiro humano desconectado: nada sai', () => {
    const seed = seedWithManilhas(2, 1);
    const { runner, sched, signals, setConnected } = setup({ humans: [0], seed, botSignalSpacingMs: SIGNAL_SPACING });
    runner.start();
    // Signal timers were scheduled (besides the turn timer): what follows suppresses or cancels them.
    expect(sched.pending).toBeGreaterThan(1);
    setConnected(0, false);
    sched.advance(10 * SIGNAL_SPACING);
    expect(signals).toEqual([]);
  });

  it('stop cancela os sinais pendentes', () => {
    const seed = seedWithManilhas(2, 1);
    const { runner, sched, signals } = setup({ humans: [0], seed, botSignalSpacingMs: SIGNAL_SPACING });
    runner.start();
    // Signal timers were scheduled (besides the turn timer): what follows suppresses or cancels them.
    expect(sched.pending).toBeGreaterThan(1);
    runner.stop();
    expect(sched.pending).toBe(0);
    sched.advance(10 * SIGNAL_SPACING);
    expect(signals).toEqual([]);
  });
});
