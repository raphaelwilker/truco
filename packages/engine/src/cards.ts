import type { Card, Rank, Suit } from './types';

/** Ordinary strength order, weakest to strongest. */
export const RANK_ORDER: readonly Rank[] = ['Q', 'J', 'K', 'A', '2', '3'];
/** Manilha suit order, weakest to strongest. */
export const SUIT_ORDER: readonly Suit[] = ['diamonds', 'spades', 'hearts', 'clubs'];

export function createDeck(): Card[] {
  const deck: Card[] = [];
  for (const suit of SUIT_ORDER) for (const rank of RANK_ORDER) deck.push({ rank, suit });
  return deck;
}

export function manilhaFor(vira: Card): Rank {
  const i = RANK_ORDER.indexOf(vira.rank);
  return RANK_ORDER[(i + 1) % RANK_ORDER.length] as Rank;
}

/** Strength of the weakest manilha: above every ordinary rank. */
export const MANILHA_BASE = RANK_ORDER.length;
/** Ordinary strength from which a card counts as "top" (a 3 or any manilha: 8 of the 24 cards). */
export const TOP_STRENGTH = RANK_ORDER.indexOf('3');

export function isManilha(card: Card, manilha: Rank): boolean {
  return card.rank === manilha;
}

export function cardStrength(card: Card, manilha: Rank): number {
  if (isManilha(card, manilha)) return MANILHA_BASE + SUIT_ORDER.indexOf(card.suit);
  // ordinary cards: index in the strength order (the manilha rank's slot is simply unused)
  return RANK_ORDER.indexOf(card.rank);
}
