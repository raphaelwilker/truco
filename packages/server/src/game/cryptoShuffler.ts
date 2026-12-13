import { randomInt } from 'node:crypto';
import type { Shuffler } from '@truco/engine';

/** Fisher-Yates shuffle driven by `crypto.randomInt` (never a 32-bit seed). Returns a new array. */
export function cryptoShuffler(): Shuffler {
  return (deck) => {
    const out = deck.map((c) => ({ ...c }));
    for (let i = out.length - 1; i > 0; i--) {
      const j = randomInt(0, i + 1);
      const tmp = out[i]!;
      out[i] = out[j]!;
      out[j] = tmp;
    }
    return out;
  };
}
