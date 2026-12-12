import { describe, expect, it } from 'vitest';
import { IllegalActionError, chooseAction, createMatch, filterEvent, legalActions, mulberry32, reduce, viewFor } from '../src/index';
import type { Action, Card, GameEvent, HandState, MatchState, Seat } from '../src/index';
import { simulateMatch } from './helpers';

const c = (rank: Card['rank'], suit: Card['suit']): Card => ({ rank, suit });
const SEATS: Seat[] = [0, 1, 2, 3];

/** Manilha 'A'. Seat 0 holds the strongest cards and wins every trick it plays in. */
const HANDS: Card[][] = [
  [c('3', 'spades'), c('2', 'spades'), c('A', 'spades')],
  [c('Q', 'hearts'), c('Q', 'diamonds'), c('J', 'hearts')],
  [c('J', 'diamonds'), c('K', 'spades'), c('K', 'hearts')],
  [c('Q', 'clubs'), c('J', 'clubs'), c('K', 'clubs')],
];

/** Match with custom hands (manilha 'A'); seat 0 opens (set explicitly, not left to the seed's dealer). */
function withHands(hands: Card[][], opts: { initialScores?: [number, number] } = {}): MatchState {
  const state = createMatch({ seed: 1, ...opts }).state;
  const hand = state.hand as HandState;
  return { ...state, hand: { ...hand, hands: hands.map((h) => [...h]), manilha: 'A', turn: 0, trickLeader: 0 } };
}

/** Seat 0 opens and holds the strongest cards (see HANDS). */
const rigged = (opts: { initialScores?: [number, number] } = {}): MatchState => withHands(HANDS, opts);

const only = (card: Card): Card[] => [card, c('Q', 'clubs'), c('Q', 'diamonds')];
const playCardOf = (seat: Seat, card: Card): Action => ({ type: 'play', seat, card });

function run(state: MatchState, actions: Action[]): { state: MatchState; events: GameEvent[] } {
  let s = state;
  const events: GameEvent[] = [];
  for (const a of actions) {
    const r = reduce(s, a);
    s = r.state;
    events.push(...r.events);
  }
  return { state: s, events };
}

const playSlot = (seat: Seat, slot = 0): Action => ({ type: 'play', seat, card: HANDS[seat]![slot] as Card });
const fold = (seat: Seat): Action => ({ type: 'fold', seat });
const requestBet = (seat: Seat): Action => ({ type: 'requestBet', seat });
const respond = (seat: Seat, response: 'accept' | 'raise' | 'run'): Action => ({ type: 'respondBet', seat, response });
const handOf = (s: MatchState): HandState => s.hand as HandState;
/** A card as a "rank-suit" key. */
const cardKey = (card: Card): string => `${card.rank}-${card.suit}`;
/** Every card-shaped object found anywhere inside `value`, as "rank-suit" keys. */
function collectCards(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(collectCards);
  if (value === null || typeof value !== 'object') return [];
  const o = value as Record<string, unknown>;
  const own = typeof o.rank === 'string' && typeof o.suit === 'string' ? [cardKey(o as unknown as Card)] : [];
  return [...own, ...Object.values(o).flatMap(collectCards)];
}
const hasFold = (s: MatchState, seat: Seat): boolean => legalActions(s, seat).some((a) => a.type === 'fold');

describe('fold legality', () => {
  it('any seat may fold at any time in a normal hand, on or off its turn', () => {
    const s = rigged();
    for (const seat of SEATS) expect(hasFold(s, seat)).toBe(true);
    expect(viewFor(s, 2).legal).toEqual([fold(2)]);
    expect(viewFor(s, 0).legal).toContainEqual(fold(0));
  });

  it('cannot fold twice, and a folded seat has no legal actions', () => {
    const s = run(rigged(), [fold(2)]).state;
    expect(() => reduce(s, fold(2))).toThrow(IllegalActionError);
    expect(legalActions(s, 2)).toEqual([]);
    expect(viewFor(s, 2).legal).toEqual([]);
  });

  it('is not legal in eleven or iron hands', () => {
    for (const scores of [[11, 5], [11, 11]] as Array<[number, number]>) {
      let s = createMatch({ seed: 1, initialScores: scores }).state;
      expect(() => reduce(s, fold(0))).toThrow(IllegalActionError);
      if (s.phase === 'elevenDecision') s = reduce(s, { type: 'decideEleven', seat: 0, play: true }).state;
      for (const seat of SEATS) {
        expect(hasFold(s, seat)).toBe(false);
        expect(() => reduce(s, fold(seat))).toThrow(IllegalActionError);
      }
    }
  });

  it('is not legal while a bet is pending, for either team (the team answers with the run response)', () => {
    const s = run(rigged(), [requestBet(0)]).state;
    for (const seat of SEATS) {
      expect(hasFold(s, seat)).toBe(false);
      expect(() => reduce(s, fold(seat))).toThrow(IllegalActionError);
    }
    expect(legalActions(s, 1).map((a) => a.type)).toContain('respondBet');
  });

  it('is legal again once the bet is answered, and not after the hand is over', () => {
    const s = run(rigged(), [requestBet(0), respond(1, 'accept')]).state;
    expect(hasFold(s, 3)).toBe(true);
    const over = run(rigged(), [fold(0), fold(2)]).state;
    expect(over.phase).toBe('handOver');
    for (const seat of SEATS) expect(legalActions(over, seat)).toEqual([{ type: 'nextHand' }]);
  });
});

describe('fold effects', () => {
  it('discards the seat hand, flags it and emits a card-free event', () => {
    const { state, events } = run(rigged(), [fold(3)]);
    expect(handOf(state).hands[3]).toEqual([]);
    expect(handOf(state).folded).toEqual([false, false, false, true]);
    expect(events).toEqual([{ type: 'folded', seat: 3 }]);
  });

  it('keeps cards already played on the table', () => {
    const { state } = run(rigged(), [playSlot(0), fold(0)]);
    expect(handOf(state).trickPlays).toEqual([{ seat: 0, card: HANDS[0]![0] }]);
    expect(handOf(state).hands[0]).toEqual([]);
    expect(viewFor(state, 1).table).toHaveLength(1);
  });

  it('resets the flags on the next hand', () => {
    const over = run(rigged(), [fold(0), fold(2)]).state;
    const next = reduce(over, { type: 'nextHand' }).state;
    expect(handOf(next).folded).toEqual([false, false, false, false]);
    expect(viewFor(next, 0).folded).toEqual([false, false, false, false]);
  });
});

describe('turn order with folded seats', () => {
  it('passes the turn on when the seat to act folds', () => {
    const s = run(rigged(), [fold(0)]).state;
    expect(handOf(s).turn).toBe(1);
    expect(viewFor(s, 1).turn).toBe(1);
  });

  it('skips a folded seat that is not yet its turn', () => {
    const s = run(rigged(), [fold(1), playSlot(0)]).state;
    expect(handOf(s).turn).toBe(2);
  });

  it('closes the trick when everybody still in has played, and the winner leads', () => {
    const { state, events } = run(rigged(), [fold(2), playSlot(0), playSlot(1), playSlot(3)]);
    expect(events.filter((e) => e.type === 'trickEnded')).toEqual([{ type: 'trickEnded', winner: 0 }]);
    expect(handOf(state).trickResults).toEqual([0]);
    expect(handOf(state).turn).toBe(0);
  });

  it('closes the trick at once when the last pending seat folds', () => {
    const { state, events } = run(rigged(), [playSlot(0), playSlot(1), playSlot(2), fold(3)]);
    expect(events.map((e) => e.type)).toEqual(['cardPlayed', 'cardPlayed', 'cardPlayed', 'folded', 'trickEnded']);
    expect(handOf(state).trickPlays).toEqual([]);
    expect(handOf(state).turn).toBe(0);
  });

  it('a folded trick winner hands the lead to the winner partner, so the winning team keeps it', () => {
    const { state } = run(rigged(), [playSlot(0), playSlot(1), playSlot(2), fold(0), playSlot(3)]);
    expect(handOf(state).trickResults).toEqual([0]);
    expect(handOf(state).turn).toBe(2);
    expect(handOf(state).trickLeader).toBe(2);
  });

  it('a tie inside a trick with a folded seat leaves the lead where it was', () => {
    const s = withHands([only(c('K', 'spades')), only(c('K', 'hearts')), only(c('J', 'spades')), only(c('J', 'hearts'))]);
    const { state, events } = run(s, [fold(2), playCardOf(0, c('K', 'spades')), playCardOf(1, c('K', 'hearts')), playCardOf(3, c('J', 'hearts'))]);
    expect(events.find((e) => e.type === 'trickEnded')).toEqual({ type: 'trickEnded', winner: null });
    expect(handOf(state).trickResults).toEqual([null]);
    expect(handOf(state).turn).toBe(0);
  });

  it('when the trick winner folded after playing and the partner tie rule gave the trick to it, the partner leads', () => {
    const s = withHands([only(c('K', 'spades')), only(c('J', 'spades')), only(c('K', 'hearts')), only(c('J', 'hearts'))]);
    const { state } = run(s, [
      playCardOf(0, c('K', 'spades')), playCardOf(1, c('J', 'spades')), playCardOf(2, c('K', 'hearts')),
      fold(0), playCardOf(3, c('J', 'hearts')),
    ]);
    expect(handOf(state).trickResults).toEqual([0]);
    expect(handOf(state).turn).toBe(2);
  });

  it('a tie where the trick leader folded before playing is led from the next seat still in the hand', () => {
    const s = withHands([only(c('J', 'spades')), only(c('K', 'spades')), only(c('K', 'hearts')), only(c('J', 'hearts'))]);
    const folded = run(s, [fold(0)]).state;
    expect(handOf(folded).trickLeader).toBe(1);
    const { state } = run(folded, [playCardOf(1, c('K', 'spades')), playCardOf(2, c('K', 'hearts')), playCardOf(3, c('J', 'hearts'))]);
    expect(handOf(state).trickResults).toEqual([null]);
    expect(handOf(state).turn).toBe(1);
    expect(handOf(state).trickLeader).toBe(1);
  });

  it('a tie where the leader played and then folded is led from the next seat still in the hand', () => {
    const s = withHands([only(c('K', 'spades')), only(c('K', 'hearts')), only(c('J', 'spades')), only(c('J', 'hearts'))]);
    const { state } = run(s, [
      playCardOf(0, c('K', 'spades')), playCardOf(1, c('K', 'hearts')), fold(0), playCardOf(2, c('J', 'spades')), playCardOf(3, c('J', 'hearts')),
    ]);
    expect(handOf(state).trickResults).toEqual([null]);
    expect(handOf(state).turn).toBe(1);
  });

  it('the opening seat folding before playing hands the trick lead to the next active seat', () => {
    const s = run(rigged(), [fold(0)]).state;
    expect(handOf(s).trickLeader).toBe(1);
    expect(handOf(run(rigged(), [playSlot(0), fold(0)]).state).trickLeader).toBe(0);
  });

  it('a folded seat cannot play a card even if the turn were handed to it', () => {
    const s = run(rigged(), [fold(0)]).state;
    const forced: MatchState = { ...s, hand: { ...handOf(s), turn: 0, hands: HANDS.map((h) => [...h]) } };
    expect(() => reduce(forced, playSlot(0))).toThrow(IllegalActionError);
  });

  it('a partner plays alone for the team and the hand still finishes by tricks', () => {
    const { state, events } = run(rigged(), [
      fold(2),
      playSlot(0, 0), playSlot(1, 0), playSlot(3, 0),
      playSlot(0, 1), playSlot(1, 1), playSlot(3, 1),
    ]);
    expect(state.phase).toBe('handOver');
    expect(events.find((e) => e.type === 'handEnded')).toMatchObject({ winner: 0, points: 1, reason: 'tricks' });
  });
});

describe('both seats of a team folded', () => {
  it('ends the hand at once; the other team takes the stake in force', () => {
    const { state, events } = run(rigged(), [fold(1), fold(3)]);
    expect(state.phase).toBe('handOver');
    expect(state.scores).toEqual([1, 0]);
    expect(events.map((e) => e.type)).toEqual(['folded', 'folded', 'handEnded']);
    expect(events[2]).toMatchObject({ winner: 0, points: 1, reason: 'run', scores: [1, 0] });
  });

  it('pays the accepted stake and can end the match', () => {
    const s = run(rigged({ initialScores: [0, 10] }), [
      requestBet(0),
      respond(1, 'accept'),
      fold(0),
    ]).state;
    const { state, events } = run(s, [fold(2)]);
    expect(state.scores).toEqual([0, 13]);
    expect(state.phase).toBe('matchOver');
    expect(state.winner).toBe(1);
    expect(events.filter((e) => e.type === 'matchEnded')).toHaveLength(1);
    expect(events.find((e) => e.type === 'handEnded')).toMatchObject({ winner: 1, points: 3, reason: 'run' });
  });
});

describe('bets with folded seats', () => {
  it('only a seat still in the hand may answer, and a folded one never requests', () => {
    const s = run(rigged(), [fold(1), requestBet(0)]).state;
    expect(legalActions(s, 1)).toEqual([]);
    expect(() => reduce(s, respond(1, 'accept'))).toThrow(IllegalActionError);
    expect(legalActions(s, 3).filter((a) => a.type === 'respondBet')).toHaveLength(3);
    expect(reduce(s, respond(3, 'accept')).state.hand?.stake).toBe(3);
  });

  it('running a bet still ends the hand for the whole team', () => {
    const s = run(rigged(), [fold(1), requestBet(0)]).state;
    const { state } = reduce(s, respond(3, 'run'));
    expect(state.scores).toEqual([1, 0]);
  });

  it('the lone partner can raise, and the opponents raise back against it', () => {
    let s = run(rigged(), [fold(0), requestBet(1)]).state;
    expect(legalActions(s, 0)).toEqual([]);
    expect(legalActions(s, 2).map((a) => a.type)).toEqual(['respondBet', 'respondBet', 'respondBet']);
    s = run(s, [respond(2, 'raise')]).state;
    expect(handOf(s).pendingBet).toMatchObject({ toTeam: 1, proposed: 6 });
    s = run(s, [respond(3, 'raise')]).state;
    expect(handOf(s).pendingBet).toMatchObject({ toTeam: 0, proposed: 9 });
    expect(legalActions(s, 0)).toEqual([]);
    expect(() => reduce(s, respond(0, 'accept'))).toThrow(IllegalActionError);
    s = run(s, [respond(2, 'accept')]).state;
    expect(handOf(s).stake).toBe(9);
    expect(handOf(s).pendingBet).toBeNull();
  });

  it('the surviving partner accepts for the team and play resumes at the same turn', () => {
    const s = run(rigged(), [fold(1), requestBet(0)]).state;
    const { state } = reduce(s, respond(3, 'accept'));
    expect(handOf(state).stake).toBe(3);
    expect(handOf(state).turn).toBe(0);
    expect(hasFold(state, 3)).toBe(true);
  });

  it('a folded seat cannot answer or request a bet even if the turn were handed to it', () => {
    const s = run(rigged(), [fold(1), requestBet(0)]).state;
    expect(() => reduce(s, respond(1, 'run'))).toThrow(IllegalActionError);
    const base = run(rigged(), [fold(0)]).state;
    const forced: MatchState = { ...base, hand: { ...handOf(base), turn: 0 } };
    expect(() => reduce(forced, requestBet(0))).toThrow(IllegalActionError);
    expect(legalActions(forced, 0).some((a) => a.type === 'requestBet')).toBe(false);
  });
});

describe('privacy', () => {
  const discarded = HANDS[1]!;

  it('the folded event the reducer emits is identical for every seat and carries no card', () => {
    const { events } = run(rigged(), [fold(1)]);
    expect(events).toEqual([{ type: 'folded', seat: 1 }]);
    for (const seat of SEATS) {
      const seen = events.map((e) => filterEvent(e, seat));
      expect(seen).toEqual([{ type: 'folded', seat: 1 }]);
      expect(collectCards(seen)).toEqual([]);
    }
  });

  it('no view or event after the fold exposes the discarded cards', () => {
    const { state, events } = run(rigged(), [fold(1)]);
    for (const seat of SEATS) {
      const dump = JSON.stringify([viewFor(state, seat), events.map((e) => filterEvent(e, seat))]);
      if (seat !== 1) for (const card of discarded) expect(dump).not.toContain(JSON.stringify(card));
      expect(viewFor(state, seat).handSizes[1]).toBe(0);
      expect(viewFor(state, seat).folded[1]).toBe(true);
    }
    expect(viewFor(state, 0).hands[1]).toBeNull();
    expect(viewFor(state, 1).hands[1]).toEqual([]);
  });

  it('a folded seat never sees other hands', () => {
    const v = viewFor(run(rigged(), [fold(1)]).state, 1);
    expect(v.hands.filter((h, s) => s !== 1 && h !== null)).toEqual([]);
  });
});

describe('bots and simulation with folds', () => {
  it('a bot never throws nor acts when its partner or an opponent has folded', () => {
    const rng = mulberry32(7);
    for (const folder of SEATS) {
      let s = run(rigged(), [fold(folder)]).state;
      for (let guard = 0; guard < 40 && s.phase === 'inHand'; guard++) {
        let acted = false;
        for (const seat of SEATS) {
          const v = viewFor(s, seat);
          const a = chooseAction(v, rng);
          if (seat === folder) expect(a).toBeNull();
          if (!a) continue;
          s = reduce(s, a).state;
          acted = true;
          break;
        }
        expect(acted).toBe(true);
      }
    }
  });

  it('whole seeded matches finish with stand-in seats folding at random points', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const seat = (seed % 4) as Seat;
      const { state } = simulateMatch(seed, { folders: [{ seat, chance: 0.2 }] });
      expect(state.phase).toBe('matchOver');
    }
  });

  it('matches finish when a seat folds in every hand as soon as it can', () => {
    for (let seed = 1; seed <= 10; seed++) {
      expect(simulateMatch(seed, { folders: [{ seat: 0, chance: 1 }] }).state.phase).toBe('matchOver');
    }
  });
});

describe('invariants over seeded matches with random folds', () => {
  const SEEDS = 200;
  const FOLD_CHANCE = 0.08;

  /** Both seats of a team may fold; every few seeds a third seat does too. */
  const foldersFor = (seed: number): { seat: Seat; chance: number }[] => {
    const a = (seed % 4) as Seat;
    const all: Seat[] = [a, ((a + 2) % 4) as Seat];
    if (seed % 3 === 0) all.push(((a + 1) % 4) as Seat);
    return all.map((seat) => ({ seat, chance: FOLD_CHANCE }));
  };

  it('finish, never give the turn to a folded seat, keep every legal action reducible and never leak discarded cards', () => {
    const rng = mulberry32(99);
    let folds = 0;
    for (let seed = 1; seed <= SEEDS; seed++) {
      let discarded = new Set<string>();
      const { state } = simulateMatch(seed, {
        folders: foldersFor(seed),
        onStep: ({ before, action, after, events }) => {
          if (events.some((e) => e.type === 'handStarted')) discarded = new Set();
          if (action.type === 'fold') {
            folds++;
            for (const card of before.hand?.hands[action.seat] ?? []) discarded.add(cardKey(card));
          }
          for (const seat of SEATS) {
            const view = viewFor(after, seat);
            if (discarded.size > 0) {
              const seen = [...collectCards(view), ...collectCards(events.map((e) => filterEvent(e, seat)))];
              expect(seen.filter((k) => discarded.has(k)), `seed ${seed}: seat ${seat} sees a discarded card`).toEqual([]);
            }
            if (after.phase === 'inHand' && view.turn !== null) expect(view.folded[view.turn], `seed ${seed}: turn given to folded seat ${view.turn}`).toBe(false);
            for (const legal of view.legal) expect(() => reduce(after, legal), `seed ${seed}: legal action ${JSON.stringify(legal)} is not reducible`).not.toThrow();
            expect(chooseAction(view, rng)?.type, `seed ${seed}: bot chose to fold`).not.toBe('fold');
          }
        },
      });
      expect(state.phase, `seed ${seed}: match did not finish`).toBe('matchOver');
    }
    expect(folds, 'folds happened often enough to exercise the invariants').toBeGreaterThan(SEEDS);
  });
});
