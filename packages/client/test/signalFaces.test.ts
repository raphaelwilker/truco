import { describe, expect, it } from 'vitest';
import { SUIT_ORDER } from '@truco/engine';
import { SIGNAL_FACES, SIGNAL_SUITS, isFromPartner } from '../src/ui/signalFaces';

describe('signal faces', () => {
  it('one face per suit, as in the spec', () => {
    expect(SIGNAL_FACES).toEqual({ diamonds: '😛', spades: '😚', hearts: '😳', clubs: '😉' });
  });

  it('four distinct faces', () => {
    expect(new Set(Object.values(SIGNAL_FACES)).size).toBe(4);
  });

  it('suits in the engine order (ouros, espadas, copas, paus)', () => {
    expect(SIGNAL_SUITS).toEqual(SUIT_ORDER);
    expect(SIGNAL_SUITS).toEqual(['diamonds', 'spades', 'hearts', 'clubs']);
  });
});

describe('isFromPartner', () => {
  it("accepts only the viewer's partner (seat + 2)", () => {
    expect(isFromPartner({ from: 2, suit: 'clubs' }, 0)).toBe(true);
    expect(isFromPartner({ from: 3, suit: 'clubs' }, 1)).toBe(true);
    expect(isFromPartner({ from: 1, suit: 'clubs' }, 0)).toBe(false);
    expect(isFromPartner({ from: 0, suit: 'clubs' }, 0)).toBe(false);
    expect(isFromPartner({ from: 2, suit: 'clubs' }, null)).toBe(false);
  });
});
