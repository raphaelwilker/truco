import { describe, expect, it } from 'vitest';
import { isTensionMoment } from '../src/ui/tension';

const state = (scores: [number, number], stake: 1 | 3 | 6 | 9 | 12) => ({ scores, stake });

describe('isTensionMoment', () => {
  it('is calm early in the match', () => {
    expect(isTensionMoment(state([0, 0], 1))).toBe(false);
    expect(isTensionMoment(state([4, 5], 3))).toBe(false);
  });
  it('is tense when the hand is worth 12', () => {
    expect(isTensionMoment(state([0, 0], 12))).toBe(true);
  });
  it('is tense when a team score plus the stake reaches 12', () => {
    expect(isTensionMoment(state([6, 0], 6))).toBe(true);
    expect(isTensionMoment(state([0, 3], 9))).toBe(true);
    expect(isTensionMoment(state([5, 0], 6))).toBe(false);
  });
  it('is tense when a team has 9 points or more', () => {
    expect(isTensionMoment(state([0, 9], 1))).toBe(true);
    expect(isTensionMoment(state([8, 8], 1))).toBe(false);
  });
});
