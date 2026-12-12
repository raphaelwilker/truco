import type { Action, PlayerView } from '@truco/engine';

const sameCard = (a: { rank: string; suit: string }, b: { rank: string; suit: string }): boolean =>
  a.rank === b.rank && a.suit === b.suit;

/**
 * The legal action (taken verbatim from `view.legal`) that clicking hand slot `slot` of the viewer's
 * own seat would send, or null. Iron hands are face-down and use `playBlind`.
 */
export function legalActionForSlot(view: PlayerView, slot: number): Action | null {
  if (view.special === 'iron' || view.hands[view.seat] === null) {
    return view.legal.find((a) => a.type === 'playBlind' && a.seat === view.seat && a.slot === slot) ?? null;
  }
  const card = view.hands[view.seat]?.[slot];
  if (!card) return null;
  return view.legal.find((a) => a.type === 'play' && a.seat === view.seat && sameCard(a.card, card)) ?? null;
}

/** For each of the viewer's hand slots: can it be clicked right now? */
export function clickableSlots(view: PlayerView): boolean[] {
  const n = view.hands[view.seat]?.length ?? view.handSizes[view.seat] ?? 0;
  return Array.from({ length: n }, (_, i) => legalActionForSlot(view, i) !== null);
}

export function trucoAction(view: PlayerView): Action | null {
  return view.legal.find((a) => a.type === 'requestBet' && a.seat === view.seat) ?? null;
}

export function runAction(view: PlayerView): Action | null {
  return view.legal.find((a) => a.type === 'respondBet' && a.seat === view.seat && a.response === 'run') ?? null;
}
