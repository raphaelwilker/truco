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

export function foldAction(view: PlayerView): Action | null {
  return view.legal.find((a) => a.type === 'fold' && a.seat === view.seat) ?? null;
}

/** What the single CORRER button sends: declining a pending bet when one is asked of us, otherwise folding out of the hand. */
export function correrAction(view: PlayerView): Action | null {
  return runAction(view) ?? foldAction(view);
}

/** How long the "Confirmar?" prompt of the individual fold stays armed. */
export const FOLD_CONFIRM_MS = 2500;

/**
 * One press of CORRER. Declining a pending bet (the team's answer) is sent at once; the individual fold
 * is irreversible, so the first press only arms the confirmation and the next one (while armed) sends it.
 */
export function pressCorrer(view: PlayerView, armed: boolean): { send: Action | null; armed: boolean } {
  const decline = runAction(view);
  if (decline) return { send: decline, armed: false };
  const fold = foldAction(view);
  if (!fold) return { send: null, armed: false };
  return armed ? { send: fold, armed: false } : { send: null, armed: true };
}
