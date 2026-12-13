import { describe, expect, it } from 'vitest';
import { TOP_STRENGTH, cardStrength, chooseAction, createMatch, dealHand, mulberry32, reduce, seededShuffler, viewFor } from '../src/index';
import type { Action, Card, HandState, MatchState, Seat } from '../src/index';
import { simulateMatch } from './helpers';

const c = (rank: Card['rank'], suit: Card['suit']): Card => ({ rank, suit });
const contains = (legal: Action[], a: Action | null): boolean =>
  a === null || legal.some((l) => JSON.stringify(l) === JSON.stringify(a));

function withHand(state: MatchState, patch: Partial<HandState>): MatchState {
  return { ...state, hand: { ...(state.hand as HandState), ...patch } };
}

/** Exclusive upper bound for the hand seeds drawn in the calibration test. */
const MAX_SEED = 0x7fffffff;

describe('TOP_STRENGTH calibration', () => {
  it('about a fifth of 3-card hands hold at least two top cards (3s and manilhas)', () => {
    const rng = mulberry32(2024);
    const deals = 4000;
    let strong = 0;
    for (let i = 0; i < deals; i++) {
      const hand = dealHand(Math.floor(rng() * 4) as Seat, seededShuffler(Math.floor(rng() * MAX_SEED)), 'none');
      const tops = hand.hands[0]!.filter((card) => cardStrength(card, hand.manilha) >= TOP_STRENGTH).length;
      if (tops >= 2) strong++;
    }
    const share = strong / deals;
    expect(share).toBeGreaterThan(0.15);
    expect(share).toBeLessThan(0.3);
  });
});

describe('chooseAction', () => {
  it('always returns an action from view.legal (or null) across phases and seats', () => {
    for (const [seed, scores] of [[1, undefined], [2, [11, 3]], [3, [11, 11]], [4, [5, 11]]] as const) {
      let { state } = createMatch({ seed, ...(scores ? { initialScores: [...scores] as [number, number] } : {}) });
      const rng = mulberry32(seed);
      for (let i = 0; i < 400 && state.phase !== 'matchOver'; i++) {
        let next: Action | null = state.phase === 'handOver' ? { type: 'nextHand' } : null;
        for (const seat of [0, 1, 2, 3] as Seat[]) {
          const view = viewFor(state, seat);
          const a = chooseAction(view, rng);
          expect(contains(view.legal, a)).toBe(true);
          next ??= a;
        }
        if (!next) throw new Error('stuck');
        state = reduce(state, next).state;
      }
    }
  });

  it('plays the smallest card that beats the table instead of the biggest', () => {
    const { state } = createMatch({ seed: 7 });
    const s = withHand(state, {
      manilha: '2',
      turn: 3,
      trickLeader: 0,
      trickPlays: [{ seat: 0, card: c('K', 'spades') }],
      hands: [[], [], [], [c('Q', 'hearts'), c('3', 'clubs'), c('A', 'hearts'), c('2', 'clubs')]],
    });
    const a = chooseAction(viewFor(s, 3), () => 0.99);
    expect(a).toEqual({ type: 'play', seat: 3, card: c('A', 'hearts') });
  });

  it('plays its smallest card when it cannot win the trick', () => {
    const { state } = createMatch({ seed: 7 });
    const s = withHand(state, {
      manilha: '2',
      turn: 3,
      trickLeader: 0,
      trickPlays: [{ seat: 0, card: c('2', 'clubs') }],
      hands: [[], [], [], [c('J', 'hearts'), c('3', 'clubs'), c('A', 'hearts')]],
    });
    expect(chooseAction(viewFor(s, 3), mulberry32(1))).toEqual({ type: 'play', seat: 3, card: c('J', 'hearts') });
  });

  it('runs from a bet with a weak hand and accepts with a manilha', () => {
    const { state } = createMatch({ seed: 7 });
    const base = withHand(state, {
      manilha: '2',
      turn: 1,
      pendingBet: { requester: 0, toTeam: 1, proposed: 3 },
    });
    const weak = withHand(base, { hands: [[], [c('Q', 'hearts'), c('J', 'spades'), c('K', 'clubs')], [], []] });
    const strong = withHand(base, { hands: [[], [c('2', 'clubs'), c('3', 'spades'), c('A', 'hearts')], [], []] });
    expect(chooseAction(viewFor(weak, 1), mulberry32(1))).toEqual({ type: 'respondBet', seat: 1, response: 'run' });
    const a = chooseAction(viewFor(strong, 1), mulberry32(1));
    expect(a?.type).toBe('respondBet');
    expect((a as { response: string }).response).not.toBe('run');
  });

  it('plays blind in iron hands and decides eleven on combined cards', () => {
    const iron = createMatch({ seed: 5, initialScores: [11, 11] }).state;
    const a = chooseAction(viewFor(iron, 0), mulberry32(1));
    expect(a?.type).toBe('playBlind');
    const eleven = createMatch({ seed: 5, initialScores: [11, 0] }).state;
    const strong = withHand(eleven, {
      manilha: '2',
      hands: [[c('2', 'clubs'), c('3', 'spades'), c('A', 'hearts')], [], [c('2', 'hearts'), c('3', 'clubs'), c('A', 'diamonds')], []],
    });
    const weak = withHand(eleven, {
      manilha: '2',
      hands: [[c('Q', 'clubs'), c('J', 'spades'), c('K', 'hearts')], [], [c('Q', 'hearts'), c('J', 'clubs'), c('K', 'clubs')], []],
    });
    expect(chooseAction(viewFor(strong, 0), mulberry32(1))).toEqual({ type: 'decideEleven', seat: 0, play: true });
    expect(chooseAction(viewFor(weak, 2), mulberry32(1))).toEqual({ type: 'decideEleven', seat: 2, play: false });
    expect(chooseAction(viewFor(strong, 1), mulberry32(1))).toBeNull();
  });
});

describe('simulateMatch', () => {
  it('finishes 300 plain seeds with a winner at >= 12 within 2000 steps', () => {
    let elevens = 0;
    for (let seed = 1; seed <= 300; seed++) {
      const { state, steps, stats } = simulateMatch(seed);
      expect(state.winner).not.toBeNull();
      expect(Math.max(...state.scores)).toBeGreaterThanOrEqual(12);
      expect(steps).toBeLessThan(2000);
      elevens += stats.elevenHands;
    }
    expect(elevens).toBeGreaterThan(0);
  });

  it('covers iron and eleven hands from seeded scores', () => {
    let iron = 0;
    let eleven = 0;
    for (let seed = 1; seed <= 40; seed++) {
      for (const scores of [[11, 11], [11, 4], [7, 11]] as [number, number][]) {
        const { state, stats } = simulateMatch(seed, { initialScores: scores });
        expect(state.winner).not.toBeNull();
        iron += stats.ironHands;
        eleven += stats.elevenHands;
      }
    }
    expect(iron).toBeGreaterThan(0);
    expect(eleven).toBeGreaterThan(0);
  });

  it('survives a scripted three-trick draw (ninguém pontua) and plays on to a winner', () => {
    const rig = (state: MatchState): MatchState =>
      withHand(state, {
        manilha: 'A',
        hands: [
          [c('3', 'spades'), c('2', 'spades'), c('K', 'spades')],
          [c('3', 'hearts'), c('2', 'hearts'), c('K', 'hearts')],
          [c('Q', 'spades'), c('Q', 'hearts'), c('Q', 'diamonds')],
          [c('J', 'spades'), c('J', 'hearts'), c('J', 'diamonds')],
        ],
      });
    const play = (seat: Seat, card: Card): Action => ({ type: 'play', seat, card });
    const script: Action[] = [
      play(0, c('3', 'spades')), play(1, c('3', 'hearts')), play(2, c('Q', 'spades')), play(3, c('J', 'spades')),
      play(0, c('2', 'spades')), play(1, c('2', 'hearts')), play(2, c('Q', 'hearts')), play(3, c('J', 'hearts')),
      play(0, c('K', 'spades')), play(1, c('K', 'hearts')), play(2, c('Q', 'diamonds')), play(3, c('J', 'diamonds')),
    ];
    const { state, stats } = simulateMatch(1, { setup: rig, script });
    expect(stats.drawHands).toBe(1);
    expect(state.winner).not.toBeNull();
  });
});
