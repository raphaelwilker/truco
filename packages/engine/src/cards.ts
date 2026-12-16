import type { Card, Rank, Seat, Stake, Suit, Team } from './types';

export const WIN_SCORE = 12;
export const STAKE_LADDER: readonly Stake[] = [1, 3, 6, 9, 12];
/** Every seat in play order. */
export const SEATS: readonly Seat[] = [0, 1, 2, 3];
export const SEAT_COUNT = SEATS.length;
/** Cards dealt to each seat. */
export const HAND_SIZE = 3;
/** Seats 0 and 2 are team 0; seats 1 and 3, team 1. */
export const teamOf = (seat: Seat): Team => (seat % 2) as Team;
export const otherTeam = (team: Team): Team => (1 - team) as Team;
/** The other seat of the same team. */
export const partnerOf = (seat: Seat): Seat => ((seat + SEAT_COUNT / 2) % SEAT_COUNT) as Seat;
export const sameCard = (a: Card, b: Card): boolean => a.rank === b.rank && a.suit === b.suit;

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

/** Suits of the manilhas in `hand`, in SUIT_ORDER, without repeats. */
export function manilhaSuitsIn(hand: readonly Card[], vira: Card): Suit[] {
  const manilha = manilhaFor(vira);
  return SUIT_ORDER.filter((suit) => hand.some((c) => c.suit === suit && isManilha(c, manilha)));
}

/** Whether `v` is one of the four suits (untrusted input). */
export const isSuit = (v: unknown): v is Suit => typeof v === 'string' && (SUIT_ORDER as readonly string[]).includes(v);

export function cardStrength(card: Card, manilha: Rank): number {
  if (isManilha(card, manilha)) return MANILHA_BASE + SUIT_ORDER.indexOf(card.suit);
  // ordinary cards: index in the strength order (the manilha rank's slot is simply unused)
  return RANK_ORDER.indexOf(card.rank);
}
