import { describe, expect, it } from 'vitest';
import type { Card, GameEvent, PlayerView } from '@truco/engine';
import { applyEvent, emptyDisplay, fromView, matchesView } from '../src/displayState';

const c = (rank: Card['rank'], suit: Card['suit']): Card => ({ rank, suit });
const started: GameEvent = {
  type: 'handStarted',
  dealer: 3,
  vira: c('3', 'hearts'),
  manilha: 'Q',
  special: 'none',
  hands: [[c('Q', 'spades'), c('J', 'spades'), c('J', 'diamonds')], null, null, null],
  scores: [2, 5],
};

function view(over: Partial<PlayerView> = {}): PlayerView {
  return {
    seat: 0, phase: 'inHand', scores: [2, 5], special: 'none', vira: c('3', 'hearts'), manilha: 'Q', turn: 0,
    hands: [[c('Q', 'spades'), c('J', 'spades'), c('J', 'diamonds')], null, null, null],
    handSizes: [3, 3, 3, 3], table: [], trickResults: [], stake: 1, pendingBet: null, legal: [], winner: null,
    ...over,
  };
}

describe('displayState', () => {
  it('handStarted initializes hands, vira, scores and resets stake', () => {
    const s = applyEvent({ ...emptyDisplay(), stake: 6 }, started);
    expect(s.hands[0]!.cards).toHaveLength(3);
    expect(s.hands[1]).toEqual({ cards: null, size: 3 });
    expect(s.vira).toEqual(c('3', 'hearts'));
    expect(s.scores).toEqual([2, 5]);
    expect(s.stake).toBe(1);
    expect(matchesView(s, view())).toBe(true);
  });

  it('cardPlayed removes the visible card or shrinks a hidden hand, and puts it on the table', () => {
    let s = applyEvent(emptyDisplay(), started);
    s = applyEvent(s, { type: 'cardPlayed', seat: 0, card: c('J', 'spades') });
    s = applyEvent(s, { type: 'cardPlayed', seat: 1, card: c('K', 'clubs') });
    expect(s.hands[0]!.cards).toEqual([c('Q', 'spades'), c('J', 'diamonds')]);
    expect(s.hands[1]!.size).toBe(2);
    expect(s.table.map((p) => p.seat)).toEqual([0, 1]);
  });

  it('trickEnded clears the table and records the winner team (null for a tie)', () => {
    let s = applyEvent(emptyDisplay(), started);
    s = applyEvent(s, { type: 'cardPlayed', seat: 0, card: c('J', 'spades') });
    s = applyEvent(s, { type: 'trickEnded', winner: 3 });
    s = applyEvent(s, { type: 'trickEnded', winner: null });
    expect(s.table).toEqual([]);
    expect(s.trickResults).toEqual([1, null]);
  });

  it('handEnded updates scores and returns the stake to 1; unknown events are no-ops', () => {
    let s = applyEvent(emptyDisplay(), started);
    s = applyEvent(s, { type: 'betAccepted', stake: 3 });
    expect(s.stake).toBe(3);
    const same = applyEvent(s, { type: 'elevenDecision', team: 0 });
    expect(same).toBe(s);
    s = applyEvent(s, { type: 'handEnded', winner: 0, points: 3, reason: 'tricks', scores: [5, 5] });
    expect(s.scores).toEqual([5, 5]);
    expect(s.stake).toBe(1);
  });

  it('matchesView detects disagreement and fromView rebuilds it', () => {
    const s = applyEvent(emptyDisplay(), started);
    const v = view({ scores: [3, 5], stake: 3 });
    expect(matchesView(s, v)).toBe(false);
    expect(matchesView(fromView(v), v)).toBe(true);
  });

  it('ignores stake/vira/table once the hand is over', () => {
    let s = applyEvent(emptyDisplay(), started);
    s = applyEvent(s, { type: 'handEnded', winner: 0, points: 3, reason: 'tricks', scores: [2, 5] });
    const v = view({ phase: 'handOver', stake: 3, hands: [[], null, null, null], handSizes: [0, 0, 0, 0] });
    s = { ...s, hands: s.hands.map(() => ({ cards: [], size: 0 })) };
    expect(matchesView(s, v)).toBe(true);
    expect(fromView(v).stake).toBe(1);
  });

  it('tracks proposals: a raise implicitly accepts the previous one, accept sets Valendo, handEnded resets', () => {
    let s = applyEvent(emptyDisplay(), started);
    s = applyEvent(s, { type: 'betRequested', seat: 1, stake: 3 });
    expect([s.stake, s.proposed]).toEqual([1, 3]);
    s = applyEvent(s, { type: 'betRaised', seat: 0, stake: 6 });
    expect([s.stake, s.proposed]).toEqual([3, 6]);
    s = applyEvent(s, { type: 'betAccepted', stake: 6 });
    expect([s.stake, s.proposed]).toEqual([6, null]);
    s = applyEvent(s, { type: 'betRequested', seat: 1, stake: 9 });
    s = applyEvent(s, { type: 'handEnded', winner: 0, points: 6, reason: 'run', scores: [8, 5] });
    expect([s.stake, s.proposed]).toEqual([1, null]);
  });

  it('matchesView compares the pending proposal', () => {
    const pb = { requester: 1 as const, toTeam: 0 as const, proposed: 3 as const };
    let s = applyEvent(emptyDisplay(), started);
    expect(matchesView(s, view({ pendingBet: pb }))).toBe(false);
    s = applyEvent(s, { type: 'betRequested', seat: 1, stake: 3 });
    expect(matchesView(s, view({ pendingBet: pb }))).toBe(true);
    expect(fromView(view({ pendingBet: pb })).proposed).toBe(3);
  });
});
