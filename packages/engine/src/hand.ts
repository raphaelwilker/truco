import type { Card, GameEvent, HandState, Seat, Special, Stake, Team } from './types';
import { createDeck, manilhaFor } from './cards';
import { mulberry32, shuffle } from './rng';
import { decideHand, resolveTrick } from './rules';

export class IllegalActionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'IllegalActionError';
  }
}

const nextSeat = (seat: Seat): Seat => ((seat + 1) % 4) as Seat;

/** Deals 3 cards per seat plus the vira; the seat after the dealer opens. */
export function dealHand(dealer: Seat, seed: number, special: Special): HandState {
  const deck = shuffle(createDeck(), mulberry32(seed));
  const hands = [0, 1, 2, 3].map((s) => deck.slice(s * 3, s * 3 + 3));
  const vira = deck[12] as Card;
  const first = nextSeat(dealer);
  return {
    dealer,
    vira,
    manilha: manilhaFor(vira),
    special,
    hands,
    turn: first,
    trickLeader: first,
    trickPlays: [],
    trickResults: [],
    stake: 1,
    lastRaiserTeam: null,
    betsLocked: special === 'iron',
    pendingBet: null,
    result: { status: 'pending' },
  };
}

/** Plays a card (pure: returns a new state). Throws IllegalActionError when not allowed. */
export function playCard(
  hand: HandState,
  seat: Seat,
  card: Card,
): { hand: HandState; events: GameEvent[] } {
  if (hand.result.status !== 'pending') throw new IllegalActionError('hand is over');
  if (hand.pendingBet) throw new IllegalActionError('bet pending');
  if (seat !== hand.turn) throw new IllegalActionError('not your turn');
  const idx = (hand.hands[seat] ?? []).findIndex((c) => c.rank === card.rank && c.suit === card.suit);
  if (idx < 0) throw new IllegalActionError('card not in hand');

  const hands = hand.hands.map((h, s) => (s === seat ? h.filter((_, i) => i !== idx) : [...h]));
  const trickPlays = [...hand.trickPlays, { seat, card: { ...card } }];
  const events: GameEvent[] = [{ type: 'cardPlayed', seat, card: { ...card } }];
  const next: HandState = { ...hand, hands, trickPlays, trickResults: [...hand.trickResults], turn: nextSeat(seat) };

  if (trickPlays.length === 4) {
    const winner = resolveTrick(trickPlays, hand.manilha);
    events.push({ type: 'trickEnded', winner });
    next.trickResults.push(winner === null ? null : ((winner % 2) as 0 | 1));
    next.trickPlays = [];
    if (winner !== null) next.trickLeader = winner;
    next.turn = next.trickLeader;
    next.result = decideHand(next.trickResults);
  }
  return { hand: next, events };
}

const NEXT_STAKE: Partial<Record<Stake, Stake>> = { 1: 3, 3: 6, 6: 9, 9: 12 };

/** Proposes the next stake on the ladder. Only on the seat's turn; throws IllegalActionError otherwise. */
export function requestBet(hand: HandState, seat: Seat): { hand: HandState; events: GameEvent[] } {
  if (hand.result.status !== 'pending') throw new IllegalActionError('hand is over');
  if (hand.betsLocked) throw new IllegalActionError('bets locked');
  if (hand.pendingBet) throw new IllegalActionError('bet pending');
  if (seat !== hand.turn) throw new IllegalActionError('not your turn');
  if (hand.lastRaiserTeam === ((seat % 2) as Team)) throw new IllegalActionError('your team raised last');
  const proposed = NEXT_STAKE[hand.stake];
  if (proposed === undefined) throw new IllegalActionError('stake already at maximum');
  const pendingBet = { requester: seat, toTeam: (1 - (seat % 2)) as Team, proposed };
  return { hand: { ...hand, pendingBet }, events: [{ type: 'betRequested', seat, stake: proposed }] };
}

/** Answers the pending bet. A run ends the hand and reports who wins and how many points. */
export function respondBet(
  hand: HandState,
  seat: Seat,
  response: 'accept' | 'raise' | 'run',
): { hand: HandState; events: GameEvent[]; runWinner?: { team: Team; points: number } } {
  const bet = hand.pendingBet;
  if (hand.result.status !== 'pending') throw new IllegalActionError('hand is over');
  if (!bet) throw new IllegalActionError('no bet pending');
  if (seat % 2 !== bet.toTeam) throw new IllegalActionError('not your bet to answer');
  const requesterTeam = (bet.requester % 2) as Team;

  if (response === 'accept') {
    return {
      hand: { ...hand, stake: bet.proposed, lastRaiserTeam: requesterTeam, pendingBet: null },
      events: [{ type: 'betAccepted', stake: bet.proposed }],
    };
  }
  if (response === 'raise') {
    const proposed = NEXT_STAKE[bet.proposed];
    if (proposed === undefined) throw new IllegalActionError('stake already at maximum');
    const pendingBet = { requester: seat, toTeam: requesterTeam, proposed };
    // A raise implicitly accepts the proposed stake.
    return { hand: { ...hand, stake: bet.proposed, pendingBet }, events: [{ type: 'betRaised', seat, stake: proposed }] };
  }
  if (response !== 'run') throw new IllegalActionError(`unknown bet response ${String(response)}`);
  const runWinner = { team: requesterTeam, points: hand.stake };
  return {
    hand: { ...hand, pendingBet: null, result: { status: 'won', team: requesterTeam } },
    events: [],
    runWinner,
  };
}
