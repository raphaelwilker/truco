import { describe, expect, it } from 'vitest';
import { MANILHA_BASE, RANK_ORDER, TOP_STRENGTH, cardStrength, createDeck, manilhaFor, manilhaSuitsIn, mulberry32, shuffle } from '../src/index';
import type { Card } from '../src/index';

const key = (c: Card) => `${c.rank}${c.suit}`;

describe('createDeck', () => {
  it('has 24 unique cards with no 4, 5, 6, 7, 8, 9 or 10', () => {
    const deck = createDeck();
    expect(deck).toHaveLength(24);
    expect(new Set(deck.map(key)).size).toBe(24);
    for (const c of deck) expect(['4', '5', '6', '7', '8', '9', '10']).not.toContain(c.rank);
    expect([...new Set(deck.map((c) => c.rank))]).toEqual([...RANK_ORDER]);
  });
});

describe('manilhaFor', () => {
  it('returns the rank after the vira', () => {
    expect(manilhaFor({ rank: '3', suit: 'clubs' })).toBe('Q');
    expect(manilhaFor({ rank: 'Q', suit: 'hearts' })).toBe('J');
    expect(manilhaFor({ rank: 'J', suit: 'hearts' })).toBe('K');
    expect(manilhaFor({ rank: 'K', suit: 'hearts' })).toBe('A');
    expect(manilhaFor({ rank: 'A', suit: 'hearts' })).toBe('2');
    expect(manilhaFor({ rank: '2', suit: 'hearts' })).toBe('3');
  });
});

describe('cardStrength', () => {
  const s = (rank: Card['rank'], suit: Card['suit']) => cardStrength({ rank, suit }, 'K');
  it('manilha beats everything, ordered by suit', () => {
    expect(s('K', 'diamonds')).toBeGreaterThan(s('3', 'clubs'));
    expect(s('K', 'clubs')).toBeGreaterThan(s('K', 'hearts'));
    expect(s('K', 'hearts')).toBeGreaterThan(s('K', 'spades'));
    expect(s('K', 'spades')).toBeGreaterThan(s('K', 'diamonds'));
  });
  it('orders ordinary cards Q < J < K < A < 2 < 3', () => {
    expect([...RANK_ORDER]).toEqual(['Q', 'J', 'K', 'A', '2', '3']);
    // use a manilha that is not in the list being compared: vira 3 -> manilha Q is handled in the next test
    const ordinary = (['J', 'K', 'A', '2', '3'] as const).map((r) => cardStrength({ rank: r, suit: 'clubs' }, 'Q'));
    expect([...ordinary].sort((x, y) => x - y)).toEqual(ordinary);
    expect(new Set(ordinary).size).toBe(5);
    expect(cardStrength({ rank: 'Q', suit: 'clubs' }, 'J')).toBeLessThan(cardStrength({ rank: 'J', suit: 'clubs' }, 'K'));
  });
  it('vira 3 wraps: the manilha Q beats a 3', () => {
    const m = manilhaFor({ rank: '3', suit: 'spades' });
    expect(cardStrength({ rank: 'Q', suit: 'diamonds' }, m)).toBeGreaterThan(cardStrength({ rank: '3', suit: 'clubs' }, m));
  });
  it('ordinary cards are 0..5, manilhas 6..9', () => {
    expect(MANILHA_BASE).toBe(6);
    expect(TOP_STRENGTH).toBe(5);
    expect(s('Q', 'clubs')).toBe(0);
    expect(s('3', 'clubs')).toBe(5);
    expect(s('K', 'diamonds')).toBe(6);
    expect(s('K', 'clubs')).toBe(9);
  });
});

describe('shuffle', () => {
  const deck = createDeck();
  it('is deterministic per seed and differs across seeds', () => {
    expect(shuffle(deck, mulberry32(1))).toEqual(shuffle(deck, mulberry32(1)));
    expect(shuffle(deck, mulberry32(1))).not.toEqual(shuffle(deck, mulberry32(2)));
  });
  it('keeps the same cards and does not mutate input', () => {
    const copy = deck.map((c) => ({ ...c }));
    const out = shuffle(deck, mulberry32(7));
    expect(deck).toEqual(copy);
    expect(out.map(key).sort()).toEqual(deck.map(key).sort());
  });
});

describe('teamOf/otherTeam em cards.ts (sem ciclo rules <-> hand)', () => {
  it('cards exporta teamOf, otherTeam e as constantes de assento', async () => {
    const cards = await import('../src/cards');
    expect(cards.teamOf(3)).toBe(1);
    expect(cards.otherTeam(0)).toBe(1);
    expect(cards.SEATS).toEqual([0, 1, 2, 3]);
    expect(cards.SEAT_COUNT).toBe(4);
    expect(cards.HAND_SIZE).toBe(3);
    expect(cards.partnerOf(1)).toBe(3);
  });
  it('rules.ts nao importa hand.ts', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(new URL('../src/rules.ts', import.meta.url), 'utf8');
    expect(src).not.toMatch(/from '\.\/hand'/);
  });
});

describe('manilhaSuitsIn', () => {
  it('returns the suits of the manilhas in the hand', () => {
    const hand: Card[] = [
      { rank: '3', suit: 'diamonds' },
      { rank: '3', suit: 'clubs' },
      { rank: 'K', suit: 'spades' },
    ];
    expect(manilhaSuitsIn(hand, { rank: '2', suit: 'hearts' })).toEqual(['diamonds', 'clubs']);
  });
  it('returns an empty list when the hand has no manilha', () => {
    const hand: Card[] = [
      { rank: 'Q', suit: 'diamonds' },
      { rank: 'A', suit: 'clubs' },
      { rank: 'K', suit: 'spades' },
    ];
    expect(manilhaSuitsIn(hand, { rank: '2', suit: 'hearts' })).toEqual([]);
  });
  it('wraps around the rank order (vira 3 -> manilha Q)', () => {
    expect(manilhaSuitsIn([{ rank: 'Q', suit: 'hearts' }], { rank: '3', suit: 'spades' })).toEqual(['hearts']);
  });
  it('lists the suits in SUIT_ORDER whatever the hand order', () => {
    const hand: Card[] = [
      { rank: 'J', suit: 'clubs' },
      { rank: 'J', suit: 'hearts' },
      { rank: 'J', suit: 'diamonds' },
    ];
    expect(manilhaSuitsIn(hand, { rank: 'Q', suit: 'spades' })).toEqual(['diamonds', 'hearts', 'clubs']);
  });
});
