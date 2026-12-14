import { SUIT_ORDER, type Suit } from '@truco/engine';

/** The partner signal for "I hold the manilha of this suit": one system emoji face per suit. */
export const SIGNAL_FACES: Record<Suit, string> = { diamonds: '😛', spades: '😚', hearts: '😳', clubs: '😉' };

/** The suits offered in the signal panel, in the engine's order (ouros, espadas, copas, paus). */
export const SIGNAL_SUITS: readonly Suit[] = SUIT_ORDER;
