import type { Action, Card, PlayerAction, Rank, Seat, Suit } from './types';
import { HAND_SIZE, RANK_ORDER, SEATS, SUIT_ORDER, sameCard } from './cards';

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const hasExactKeys = (o: Record<string, unknown>, keys: string[]): boolean => {
  const own = Object.keys(o);
  return own.length === keys.length && keys.every((k) => Object.prototype.hasOwnProperty.call(o, k));
};
const BET_RESPONSES = ['accept', 'raise', 'run'] as const;
type BetResponse = (typeof BET_RESPONSES)[number];
const parseSeat = (v: unknown): Seat | null => (Number.isInteger(v) && SEATS.includes(v as Seat) ? (v as Seat) : null);
const parseSlot = (v: unknown): number | null => (Number.isInteger(v) && (v as number) >= 0 && (v as number) < HAND_SIZE ? (v as number) : null);
const parseCard = (v: unknown): Card | null => {
  if (!isRecord(v) || !hasExactKeys(v, ['rank', 'suit'])) return null;
  if (!RANK_ORDER.includes(v.rank as Rank) || !SUIT_ORDER.includes(v.suit as Suit)) return null;
  return { rank: v.rank as Rank, suit: v.suit as Suit };
};

/** Validates untrusted input (e.g. from a socket) into an exact PlayerAction, or null. `nextHand` is never accepted. */
export function parseAction(raw: unknown): PlayerAction | null {
  if (!isRecord(raw) || typeof raw.type !== 'string') return null;
  const seat = parseSeat(raw.seat);
  if (seat === null) return null;
  switch (raw.type) {
    case 'play': {
      const card = parseCard(raw.card);
      return card && hasExactKeys(raw, ['type', 'seat', 'card']) ? { type: 'play', seat, card } : null;
    }
    case 'playBlind': {
      const slot = parseSlot(raw.slot);
      if (!hasExactKeys(raw, ['type', 'seat', 'slot']) || slot === null) return null;
      return { type: 'playBlind', seat, slot };
    }
    case 'requestBet':
    case 'fold':
      return hasExactKeys(raw, ['type', 'seat']) ? { type: raw.type, seat } : null;
    case 'respondBet': {
      const response = raw.response as BetResponse;
      if (!hasExactKeys(raw, ['type', 'seat', 'response']) || !BET_RESPONSES.includes(response)) return null;
      return { type: 'respondBet', seat, response };
    }
    case 'decideEleven':
      return hasExactKeys(raw, ['type', 'seat', 'play']) && typeof raw.play === 'boolean'
        ? { type: 'decideEleven', seat, play: raw.play }
        : null;
    default:
      return null;
  }
}

/** Structural equality of an action against the legal list. */
export function isLegal(legal: readonly Action[], action: Action): boolean {
  return legal.some((l) => {
    if (l.type !== action.type) return false;
    switch (l.type) {
      case 'nextHand': return true;
      case 'play': return action.type === 'play' && l.seat === action.seat && sameCard(l.card, action.card);
      case 'playBlind': return action.type === 'playBlind' && l.seat === action.seat && l.slot === action.slot;
      case 'respondBet': return action.type === 'respondBet' && l.seat === action.seat && l.response === action.response;
      case 'decideEleven': return action.type === 'decideEleven' && l.seat === action.seat && l.play === action.play;
      default: return 'seat' in action && l.seat === action.seat;
    }
  });
}
