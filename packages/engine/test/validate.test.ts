import { describe, expect, it } from 'vitest';
import { isLegal, parseAction } from '../src/index';

describe('parseAction', () => {
  it('accepts valid actions', () => {
    const a = { type: 'play', seat: 1, card: { rank: '3', suit: 'clubs' } };
    expect(parseAction(a)).toEqual(a);
    for (const ok of [
      { type: 'playBlind', seat: 0, slot: 2 }, { type: 'requestBet', seat: 3 }, { type: 'fold', seat: 2 },
      { type: 'respondBet', seat: 1, response: 'run' }, { type: 'decideEleven', seat: 0, play: false },
    ]) expect(parseAction(ok)).toEqual(ok);
  });
  it('rejects malformed input', () => {
    const bad: unknown[] = [
      null, 'x', 5, [], {}, { type: 'nextHand' }, { type: 'nextHand', seat: 0 },
      { type: 'play', seat: 4, card: { rank: '3', suit: 'clubs' } },
      { type: 'play', seat: '1', card: { rank: '3', suit: 'clubs' } },
      { type: 'play', seat: 1.5, card: { rank: '3', suit: 'clubs' } },
      { type: 'play', seat: 1, card: { rank: '4', suit: 'clubs' } },
      { type: 'play', seat: 1, card: { rank: '3', suit: 'clubs', x: 1 } },
      { type: 'playBlind', seat: 0, slot: 3 }, { type: 'playBlind', seat: 0, slot: -1 }, { type: 'playBlind', seat: 0, slot: 0.5 },
      { type: 'requestBet', seat: 0, x: 1 },
      { type: 'respondBet', seat: 0, response: 'nope' },
      { type: 'decideEleven', seat: 0, play: 'yes' },
      { type: 'explode', seat: 0 },
    ];
    for (const b of bad) expect(parseAction(b)).toBeNull();
  });
});

describe('isLegal', () => {
  const legal = [
    { type: 'play', seat: 1, card: { rank: '3', suit: 'clubs' } },
    { type: 'requestBet', seat: 1 },
  ] as const;
  it('compares structurally', () => {
    expect(isLegal(legal, { type: 'play', seat: 1, card: { rank: '3', suit: 'clubs' } })).toBe(true);
    expect(isLegal(legal, { type: 'requestBet', seat: 1 })).toBe(true);
  });
  it('refuses other seat, card or type', () => {
    expect(isLegal(legal, { type: 'play', seat: 2, card: { rank: '3', suit: 'clubs' } })).toBe(false);
    expect(isLegal(legal, { type: 'play', seat: 1, card: { rank: '3', suit: 'hearts' } })).toBe(false);
    expect(isLegal(legal, { type: 'requestBet', seat: 2 })).toBe(false);
    expect(isLegal(legal, { type: 'fold', seat: 1 })).toBe(false);
  });
});
