import { describe, expect, it } from 'vitest';
import { createMatch, filterEvent, legalActions, reduce, viewFor } from '../src/index';
import type { Card, GameEvent, HandState, Seat } from '../src/index';

const handOf = (s: ReturnType<typeof createMatch>['state']) => s.hand as HandState;

describe('viewFor', () => {
  it('hides other hands but shows own and sizes', () => {
    const { state } = createMatch({ seed: 5 });
    const v = viewFor(state, 1);
    expect(v.hands[0]).toBeNull();
    expect(v.handSizes[0]).toBe(3);
    expect(v.hands[1]).toEqual(handOf(state).hands[1]);
    expect(v.hands[2]).toBeNull();
    expect(v.hands[3]).toBeNull();
    expect(v.turn).toBe(0);
    expect(v.vira).toEqual(handOf(state).vira);
  });

  it('eleven hand: eleven team sees partner, opponents do not', () => {
    const { state } = createMatch({ seed: 5, initialScores: [11, 5] });
    expect(viewFor(state, 0).hands[2]).toEqual(handOf(state).hands[2]);
    expect(viewFor(state, 2).hands[0]).toEqual(handOf(state).hands[0]);
    expect(viewFor(state, 0).hands[1]).toBeNull();
    expect(viewFor(state, 1).hands[3]).toBeNull();
    expect(viewFor(state, 1).hands[0]).toBeNull();
    const played = reduce(state, { type: 'decideEleven', seat: 0, play: true }).state;
    expect(viewFor(played, 0).hands[2]).toEqual(handOf(played).hands[2]);
  });

  it('iron hand: nothing is visible, not even own hand', () => {
    const { state } = createMatch({ seed: 5, initialScores: [11, 11] });
    expect(viewFor(state, 0).hands).toEqual([null, null, null, null]);
    expect(viewFor(state, 0).handSizes).toEqual([3, 3, 3, 3]);
  });
});

describe('legalActions', () => {
  it('lists one play per card plus requestBet on the seat turn', () => {
    const { state } = createMatch({ seed: 5 });
    const acts = legalActions(state, 0);
    expect(acts.filter((a) => a.type === 'play')).toHaveLength(3);
    expect(acts).toContainEqual({ type: 'requestBet', seat: 0 });
    expect(legalActions(state, 1)).toEqual([{ type: 'fold', seat: 1 }]);
  });

  it('only the answering team has respondBet during a pending bet', () => {
    const { state } = createMatch({ seed: 5 });
    const s = reduce(state, { type: 'requestBet', seat: 0 }).state;
    expect(legalActions(s, 0)).toEqual([]);
    expect(legalActions(s, 3).map((a) => (a.type === 'respondBet' ? a.response : a.type)).sort()).toEqual([
      'accept', 'raise', 'run',
    ]);
    expect(viewFor(s, 1).pendingBet).toMatchObject({ requester: 0, proposed: 3 });
  });

  it('offers decideEleven to the eleven team and nextHand when handOver', () => {
    const { state } = createMatch({ seed: 5, initialScores: [11, 5] });
    expect(legalActions(state, 0)).toEqual([
      { type: 'decideEleven', seat: 0, play: true },
      { type: 'decideEleven', seat: 0, play: false },
    ]);
    expect(legalActions(state, 1)).toEqual([]);
    const over = reduce(state, { type: 'decideEleven', seat: 0, play: false }).state;
    expect(legalActions(over, 2)).toEqual([{ type: 'nextHand' }]);
  });

  it('eleven hands never offer requestBet', () => {
    const { state } = createMatch({ seed: 5, initialScores: [11, 5] });
    const s = reduce(state, { type: 'decideEleven', seat: 0, play: true }).state;
    expect(legalActions(s, 0).some((a) => a.type === 'requestBet')).toBe(false);
  });
});

describe('filterEvent', () => {
  it('handStarted for seat 2 contains only seat 2 cards', () => {
    const { state, events } = createMatch({ seed: 5 });
    const f = filterEvent(events[0]!, 2);
    if (f.type !== 'handStarted') throw new Error('type');
    expect(f.hands[0]).toBeNull();
    expect(f.hands[1]).toBeNull();
    expect(f.hands[3]).toBeNull();
    expect(f.hands[2]).toEqual(handOf(state).hands[2]);
  });

  it('eleven handStarted shows the partner to the eleven team only', () => {
    const { state, events } = createMatch({ seed: 5, initialScores: [11, 5] });
    const f0 = filterEvent(events[0]!, 0);
    const f1 = filterEvent(events[0]!, 1);
    if (f0.type !== 'handStarted' || f1.type !== 'handStarted') throw new Error('type');
    expect(f0.hands[2]).not.toBeNull();
    expect(f1.hands[3]).toBeNull();
    expect(f1.hands[1]).not.toBeNull();
    expect(f1.hands[2]).toBeNull();
    expect(f1.hands[0]).toBeNull();
  });

  it('uses the elevenTeam field of the event instead of recomputing from scores', () => {
    const { events } = createMatch({ seed: 5, initialScores: [11, 5] });
    const ev = events[0]!;
    if (ev.type !== 'handStarted') throw new Error('type');
    const forged = { ...ev, elevenTeam: null };
    const f = filterEvent(forged, 0);
    if (f.type !== 'handStarted') throw new Error('type');
    expect(f.hands[2]).toBeNull();
  });

  it('iron handStarted hides everything; other events pass through', () => {
    const { state, events } = createMatch({ seed: 5, initialScores: [11, 11] });
    const f = filterEvent(events[0]!, 0);
    if (f.type !== 'handStarted') throw new Error('type');
    expect(f.hands).toEqual([null, null, null, null]);
    const ev = { type: 'cardPlayed', seat: 0 as Seat, card: { rank: '3', suit: 'clubs' } as Card } as const;
    expect(filterEvent(ev, 1)).toEqual(ev);
  });

  it('denies by default: an unknown event type is refused rather than passed through', () => {
    const unknown = { type: 'futureEvent', cards: [{ rank: '3', suit: 'clubs' }] } as unknown as GameEvent;
    expect(() => filterEvent(unknown, 0)).toThrow();
  });
});

describe('iron hand blind play', () => {
  const iron = () => createMatch({ seed: 5, initialScores: [11, 11] }).state;

  it('legal lists only playBlind and never leaks card identities', () => {
    const s = iron();
    const v = viewFor(s, 0);
    expect(v.legal).toEqual([0, 1, 2].map((slot) => ({ type: 'playBlind', seat: 0, slot })));
    expect(v.legal.some((a) => 'card' in a)).toBe(false);
    const json = JSON.stringify(v);
    for (const c of handOf(s).hands[0]!) expect(json).not.toContain(JSON.stringify(c));
  });

  it('a full iron hand plays to completion via playBlind', () => {
    let s = iron();
    for (let i = 0; i < 12 && s.phase === 'inHand'; i++) {
      const seat = handOf(s).turn;
      const a = legalActions(s, seat)[0]!;
      expect(a.type).toBe('playBlind');
      s = reduce(s, a).state;
    }
    expect(s.phase).toBe('matchOver'); // 11 + 1 = 12 ends the match
    expect(s.hand?.result.status).toBe('won');
  });

  it('play by card throws in iron; playBlind throws outside iron or out of range', () => {
    const s = iron();
    expect(() => reduce(s, { type: 'play', seat: 0, card: handOf(s).hands[0]![0] as Card })).toThrow();
    expect(() => reduce(s, { type: 'playBlind', seat: 0, slot: 3 })).toThrow();
    expect(() => reduce(s, { type: 'playBlind', seat: 1, slot: 0 })).toThrow();
    const n = createMatch({ seed: 5 }).state;
    expect(() => reduce(n, { type: 'playBlind', seat: 0, slot: 0 })).toThrow();
  });
});
