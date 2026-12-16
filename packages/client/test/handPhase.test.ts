import { describe, expect, it } from 'vitest';
import { isHandInProgress } from '../src/handPhase';

describe('isHandInProgress', () => {
  it('is true while a hand is played or decided (mão de onze)', () => {
    expect(isHandInProgress('inHand')).toBe(true);
    expect(isHandInProgress('elevenDecision')).toBe(true);
  });

  it('is false between hands, after the match and before any view', () => {
    expect(isHandInProgress('handOver')).toBe(false);
    expect(isHandInProgress('matchOver')).toBe(false);
    expect(isHandInProgress(undefined)).toBe(false);
  });
});
