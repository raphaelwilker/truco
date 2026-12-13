import { describe, expect, it } from 'vitest';
import { IllegalActionError, createMatch, legalActions, reduce, viewFor } from '../src/index';
import type { Action, Card, GameEvent, HandState, MatchState, Seat } from '../src/index';

const c = (rank: Card['rank'], suit: Card['suit']): Card => ({ rank, suit });

/** Seat 0 wins every trick (manilha 'A'). */
const WIN0: Card[][] = [
  [c('3', 'spades'), c('2', 'spades'), c('A', 'spades')],
  [c('Q', 'hearts'), c('Q', 'diamonds'), c('J', 'hearts')],
  [c('J', 'diamonds'), c('K', 'spades'), c('K', 'hearts')],
  [c('Q', 'clubs'), c('J', 'clubs'), c('K', 'clubs')],
];
/** Every trick tied between opponents. */
const DRAW: Card[][] = [
  [c('3', 'spades'), c('2', 'spades'), c('K', 'spades')],
  [c('3', 'hearts'), c('2', 'hearts'), c('K', 'hearts')],
  [c('Q', 'spades'), c('Q', 'hearts'), c('Q', 'diamonds')],
  [c('J', 'spades'), c('J', 'hearts'), c('J', 'diamonds')],
];

function withHands(state: MatchState, hands: Card[][]): MatchState {
  const hand = state.hand as HandState;
  return { ...state, hand: { ...hand, hands, manilha: 'A' } };
}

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

/** Plays out the hand in dealing order (seat 0 first) until it ends. */
function playOut(state: MatchState, hands: Card[][], rounds = 3): { state: MatchState; events: GameEvent[] } {
  const actions: Action[] = [];
  for (let r = 0; r < rounds; r++)
    for (const seat of [0, 1, 2, 3] as Seat[]) actions.push({ type: 'play', seat, card: hands[seat]![r] as Card });
  let s = state;
  const events: GameEvent[] = [];
  for (const a of actions) {
    if (s.phase !== 'inHand') break;
    const r = reduce(s, a);
    s = r.state;
    events.push(...r.events);
  }
  return { state: s, events };
}

const count = (events: GameEvent[], type: GameEvent['type']) => events.filter((e) => e.type === type).length;

describe('createMatch', () => {
  it('starts 0x0 with dealer 3, hand 1 dealt', () => {
    const { state, events } = createMatch({ seed: 1 });
    expect(state.scores).toEqual([0, 0]);
    expect(state.dealer).toBe(3);
    expect(state.phase).toBe('inHand');
    expect(state.hand?.turn).toBe(0);
    expect(events.map((e) => e.type)).toEqual(['handStarted']);
  });
});

describe('hand flow', () => {
  it('adds stake to the winning team, then nextHand rotates the dealer', () => {
    const m = withHands(createMatch({ seed: 1 }).state, WIN0);
    const { state, events } = playOut(m, WIN0);
    expect(state.scores).toEqual([1, 0]);
    expect(state.phase).toBe('handOver');
    expect(state.lastHand).toEqual({ winner: 0, points: 1, reason: 'tricks' });
    expect(events.find((e) => e.type === 'handEnded')).toEqual({
      type: 'handEnded', winner: 0, points: 1, reason: 'tricks', scores: [1, 0],
    });
    const next = reduce(state, { type: 'nextHand' });
    expect(next.state.dealer).toBe(0);
    expect(next.state.phase).toBe('inHand');
    expect(next.state.hand?.turn).toBe(1);
    expect(next.events.map((e) => e.type)).toEqual(['handStarted']);
  });

  it('scores nothing when all three tricks tie', () => {
    const m = withHands(createMatch({ seed: 1 }).state, DRAW);
    const { state, events } = playOut(m, DRAW);
    expect(state.scores).toEqual([0, 0]);
    expect(state.phase).toBe('handOver');
    expect(events.find((e) => e.type === 'handEnded')).toMatchObject({ winner: null, points: 0 });
    expect(reduce(state, { type: 'nextHand' }).state.phase).toBe('inHand');
  });

  it('rejects a repeated action without changing state', () => {
    const m = createMatch({ seed: 3 }).state;
    const card = (m.hand as HandState).hands[0]![0] as Card;
    const a: Action = { type: 'play', seat: 0, card };
    const s1 = reduce(m, a).state;
    const snapshot = JSON.stringify(s1);
    expect(() => reduce(s1, a)).toThrow(IllegalActionError);
    expect(JSON.stringify(s1)).toBe(snapshot);
  });

  it('rejects actions in the wrong phase', () => {
    const m = createMatch({ seed: 3 }).state;
    expect(() => reduce(m, { type: 'nextHand' })).toThrow(IllegalActionError);
    expect(() => reduce(m, { type: 'decideEleven', seat: 0, play: true })).toThrow(IllegalActionError);
  });
});

describe('match end', () => {
  it('9 + 3-point hand reaches 12, one matchEnded, then everything throws', () => {
    let m = withHands(createMatch({ seed: 1, initialScores: [9, 0] }).state, WIN0);
    m = run(m, [{ type: 'requestBet', seat: 0 }, { type: 'respondBet', seat: 1, response: 'accept' }]).state;
    const { state, events } = playOut(m, WIN0);
    expect(state.scores).toEqual([12, 0]);
    expect(state.phase).toBe('matchOver');
    expect(state.winner).toBe(0);
    expect(count(events, 'matchEnded')).toBe(1);
    expect(() => reduce(state, { type: 'nextHand' })).toThrow(IllegalActionError);
    expect(() => reduce(state, { type: 'play', seat: 0, card: c('3', 'spades') })).toThrow(IllegalActionError);
    for (const seat of [0, 1, 2, 3] as Seat[]) {
      expect(legalActions(state, seat)).toEqual([]);
      const v = viewFor(state, seat);
      expect(v.legal).toEqual([]);
      expect(v.phase).toBe('matchOver');
      expect(v.winner).toBe(0);
      expect(v.turn).toBeNull();
    }
  });

  it('rejects an unknown action type without touching the state', () => {
    const { state } = createMatch({ seed: 1 });
    const before = JSON.stringify(state);
    expect(() => reduce(state, { type: 'bogus' } as unknown as Action)).toThrow(IllegalActionError);
    expect(JSON.stringify(state)).toBe(before);
  });

  it('rejects a bet response other than accept/raise/run instead of treating it as run', () => {
    let m = createMatch({ seed: 1 }).state;
    m = run(m, [{ type: 'requestBet', seat: 0 }]).state;
    const before = JSON.stringify(m);
    const bogus = { type: 'respondBet', seat: 1, response: 'fold' } as unknown as Action;
    expect(() => reduce(m, bogus)).toThrow(IllegalActionError);
    expect(JSON.stringify(m)).toBe(before);
  });

  it('11 + 3 = 14 ends with a single matchEnded', () => {
    let m = withHands(createMatch({ seed: 1, initialScores: [11, 5] }).state, WIN0);
    m = reduce(m, { type: 'decideEleven', seat: 0, play: true }).state;
    const { state, events } = playOut(m, WIN0);
    expect(state.scores).toEqual([14, 5]);
    expect(count(events, 'matchEnded')).toBe(1);
    expect(state.phase).toBe('matchOver');
  });

  it('running from a bet that gives the opponent 12 ends the match', () => {
    let m = withHands(createMatch({ seed: 1, initialScores: [0, 9] }).state, WIN0);
    m = run(m, [
      { type: 'requestBet', seat: 0 },
      { type: 'respondBet', seat: 1, response: 'accept' },
      { type: 'play', seat: 0, card: WIN0[0]![0] as Card },
      { type: 'requestBet', seat: 1 },
    ]).state;
    const { state, events } = run(m, [{ type: 'respondBet', seat: 0, response: 'run' }]);
    expect(state.scores).toEqual([0, 12]);
    expect(state.winner).toBe(1);
    expect(state.phase).toBe('matchOver');
    expect(events.find((e) => e.type === 'handEnded')).toMatchObject({ winner: 1, points: 3, reason: 'run' });
    expect(count(events, 'matchEnded')).toBe(1);
  });
});

describe('eleven and iron hands', () => {
  it('11x5 asks the eleven team to decide', () => {
    const { state, events } = createMatch({ seed: 1, initialScores: [11, 5] });
    expect(state.phase).toBe('elevenDecision');
    expect(state.hand?.special).toBe('eleven');
    expect(state.elevenTeam).toBe(0);
    expect(events.map((e) => e.type)).toEqual(['handStarted', 'elevenDecision']);
    expect(events[0]).toMatchObject({ type: 'handStarted', elevenTeam: 0 });
    expect(createMatch({ seed: 1, initialScores: [3, 11] }).events[0]).toMatchObject({ elevenTeam: 1 });
    expect(createMatch({ seed: 1 }).events[0]).toMatchObject({ elevenTeam: null });
    expect(createMatch({ seed: 1, initialScores: [11, 11] }).events[0]).toMatchObject({ elevenTeam: null });
    expect(() => reduce(state, { type: 'decideEleven', seat: 1, play: true })).toThrow(IllegalActionError);
    expect(() => reduce(state, { type: 'play', seat: 0, card: (state.hand as HandState).hands[0]![0] as Card })).toThrow(
      IllegalActionError,
    );
  });

  it('playing makes the hand worth 3 with bets locked', () => {
    const m = createMatch({ seed: 1, initialScores: [11, 5] }).state;
    const { state } = reduce(m, { type: 'decideEleven', seat: 2, play: true });
    expect(state.phase).toBe('inHand');
    expect(state.hand?.stake).toBe(3);
    expect(() => reduce(state, { type: 'requestBet', seat: 0 })).toThrow(IllegalActionError);
  });

  it('running gives 1 point to the opponent', () => {
    const m = createMatch({ seed: 1, initialScores: [11, 5] }).state;
    const { state, events } = reduce(m, { type: 'decideEleven', seat: 0, play: false });
    expect(state.scores).toEqual([11, 6]);
    expect(state.phase).toBe('handOver');
    expect(state.lastHand).toEqual({ winner: 1, points: 1, reason: 'elevenRun' });
    expect(events.find((e) => e.type === 'handEnded')).toMatchObject({ reason: 'elevenRun', winner: 1, points: 1 });
  });

  it('11x11 is an iron hand worth 1 with no bets', () => {
    const { state } = createMatch({ seed: 1, initialScores: [11, 11] });
    expect(state.phase).toBe('inHand');
    expect(state.hand?.special).toBe('iron');
    expect(state.hand?.stake).toBe(1);
    expect(() => reduce(state, { type: 'requestBet', seat: 0 })).toThrow(IllegalActionError);
  });
});
