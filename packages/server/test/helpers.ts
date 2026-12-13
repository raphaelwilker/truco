import { mulberry32, shuffle, type Card, type Shuffler } from '@truco/engine';

/**
 * Seeded shuffler whose random stream continues from deal to deal (unlike `seededShuffler`, which repeats the same
 * deck). `onDeal` sees a copy of every shuffled deck, for tests that need the ground truth of who holds what.
 */
export function sequenceShuffler(seed: number, onDeal?: (deck: Card[]) => void): Shuffler {
  const rng = mulberry32(seed);
  return (deck) => {
    const shuffled = shuffle(deck, rng);
    onDeal?.(shuffled.map((c) => ({ ...c })));
    return shuffled;
  };
}
