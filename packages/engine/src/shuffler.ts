import type { Card } from './types';
import { mulberry32, shuffle } from './rng';

/** Produces a shuffled copy of the deck; injectable so a server can use cryptographic randomness. */
export type Shuffler = (deck: readonly Card[]) => Card[];

/** Deterministic shuffler (tests, local play). */
export const seededShuffler = (seed: number): Shuffler => {
  return (deck) => shuffle(deck, mulberry32(seed));
};
