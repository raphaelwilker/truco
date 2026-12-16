import { SUIT_ORDER, partnerOf, type Seat, type Suit } from '@truco/engine';
import type { SignalMessage } from '@truco/protocol';

/** The partner signal for "I hold the manilha of this suit": one system emoji face per suit. */
export const SIGNAL_FACES: Record<Suit, string> = { diamonds: '😛', spades: '😚', hearts: '😳', clubs: '😉' };

/** The suits offered in the signal panel, in the engine's order (ouros, espadas, copas, paus). */
export const SIGNAL_SUITS: readonly Suit[] = SUIT_ORDER;

/** Whether a signal comes from the viewer's partner (the server sends no other; anything else is ignored). */
export function isFromPartner(m: SignalMessage, viewer: Seat | null): boolean {
  return viewer !== null && m.from === partnerOf(viewer);
}
