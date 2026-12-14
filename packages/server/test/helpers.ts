import {
  createDeck,
  HAND_SIZE,
  manilhaSuitsIn,
  mulberry32,
  SEAT_COUNT,
  shuffle,
  type Card,
  type Seat,
  type Shuffler,
} from '@truco/engine';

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

/** Cards dealt to `seat` and the vira, from a deck as the shuffler returned it (the engine's deal order). */
export function dealtTo(deck: Card[], seat: Seat): { hand: Card[]; vira: Card } {
  return { hand: deck.slice(seat * HAND_SIZE, (seat + 1) * HAND_SIZE), vira: deck[SEAT_COUNT * HAND_SIZE]! };
}

/** First seed whose first `sequenceShuffler` deal gives `seat` at least `min` manilhas. */
export function seedWithManilhas(seat: Seat, min: number): number {
  for (let seed = 1; ; seed++) {
    const decks: Card[][] = [];
    sequenceShuffler(seed, (d) => decks.push(d))(createDeck());
    const { hand, vira } = dealtTo(decks[0]!, seat);
    if (manilhaSuitsIn(hand, vira).length >= min) return seed;
  }
}
