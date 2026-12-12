import { describe, expect, it } from 'vitest';
import { displayScore } from '../src/ui/score';

describe('displayScore', () => {
  it('clamps to 12', () => {
    expect([0, 11, 12, 14].map(displayScore)).toEqual([0, 11, 12, 12]);
  });
});
