import { describe, expect, it } from 'vitest';
import { createDeck } from '@truco/engine';
import { cryptoShuffler } from '../src/game/cryptoShuffler';

const key = (c: { rank: string; suit: string }) => `${c.rank}-${c.suit}`;

describe('cryptoShuffler', () => {
  it('devolve as 24 cartas distintas do baralho sem alterar a entrada', () => {
    const deck = createDeck();
    const copy = JSON.stringify(deck);
    const out = cryptoShuffler()(deck);
    expect(out).toHaveLength(24);
    expect(new Set(out.map(key)).size).toBe(24);
    expect([...out.map(key)].sort()).toEqual([...deck.map(key)].sort());
    expect(JSON.stringify(deck)).toBe(copy);
    expect(out).not.toBe(deck);
  });

  it('duas chamadas seguidas diferem', () => {
    const shuffler = cryptoShuffler();
    const a = shuffler(createDeck()).map(key).join(',');
    const b = shuffler(createDeck()).map(key).join(',');
    expect(a).not.toBe(b);
  });
});
