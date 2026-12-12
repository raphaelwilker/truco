import { describe, expect, it } from 'vitest';
import { decideHand, resolveTrick } from '../src/index';
import type { HandResult, Play, TrickResult } from '../src/index';

const T0: TrickResult = 0;
const T1: TrickResult = 1;
const N: TrickResult = null;
const pending: HandResult = { status: 'pending' };
const won = (team: 0 | 1): HandResult => ({ status: 'won', team });

describe('decideHand', () => {
  const table: [string, TrickResult[], HandResult][] = [
    ['[]', [], pending],
    ['[T0]', [T0], pending],
    ['[T0,T0]', [T0, T0], won(0)],
    ['[T1,T1]', [T1, T1], won(1)],
    ['[T0,T1]', [T0, T1], pending],
    ['[T0,T1,T1]', [T0, T1, T1], won(1)],
    ['[T0,T1,T0]', [T0, T1, T0], won(0)],
    ['[N,T1]', [N, T1], won(1)],
    ['[T0,N]', [T0, N], won(0)],
    ['[N,N]', [N, N], pending],
    ['[N,N,T1]', [N, N, T1], won(1)],
    ['[N,N,N]', [N, N, N], { status: 'draw' }],
    ['[T0,T1,N]', [T0, T1, N], won(0)],
  ];
  it.each(table)('%s', (_name, results, expected) => {
    expect(decideHand(results)).toEqual(expected);
  });
});

describe('resolveTrick', () => {
  it('manilha Q clubs beats a 3', () => {
    const plays: Play[] = [
      { seat: 0, card: { rank: '3', suit: 'spades' } },
      { seat: 1, card: { rank: 'Q', suit: 'clubs' } },
    ];
    expect(resolveTrick(plays, 'Q')).toBe(1);
  });
  it('opposing tie on top returns null', () => {
    const plays: Play[] = [
      { seat: 0, card: { rank: '3', suit: 'hearts' } },
      { seat: 1, card: { rank: '3', suit: 'spades' } },
    ];
    expect(resolveTrick(plays, 'Q')).toBeNull();
  });
  it('partners tie on top: first played of them wins', () => {
    const plays: Play[] = [
      { seat: 1, card: { rank: 'J', suit: 'hearts' } },
      { seat: 2, card: { rank: '3', suit: 'hearts' } },
      { seat: 3, card: { rank: 'Q', suit: 'spades' } },
      { seat: 0, card: { rank: '3', suit: 'spades' } },
    ];
    expect(resolveTrick(plays, '2')).toBe(2);
  });
  it('three-way tie on top across both teams returns null', () => {
    const plays: Play[] = [
      { seat: 0, card: { rank: '3', suit: 'hearts' } },
      { seat: 1, card: { rank: '3', suit: 'spades' } },
      { seat: 2, card: { rank: '3', suit: 'clubs' } },
    ];
    expect(resolveTrick(plays, '2')).toBeNull();
  });
  it('tie below the top with a higher card wins', () => {
    const plays: Play[] = [
      { seat: 0, card: { rank: 'K', suit: 'hearts' } },
      { seat: 1, card: { rank: 'K', suit: 'spades' } },
      { seat: 2, card: { rank: 'A', suit: 'clubs' } },
    ];
    expect(resolveTrick(plays, '2')).toBe(2);
  });
  it('four plays: highest seat wins', () => {
    const plays: Play[] = [
      { seat: 1, card: { rank: 'J', suit: 'hearts' } },
      { seat: 2, card: { rank: 'K', suit: 'spades' } },
      { seat: 3, card: { rank: 'A', suit: 'clubs' } },
      { seat: 0, card: { rank: 'Q', suit: 'diamonds' } },
    ];
    expect(resolveTrick(plays, '2')).toBe(3);
  });
});
