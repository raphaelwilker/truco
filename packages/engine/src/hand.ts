import type { Card, GameEvent, HandState, Seat, Special, Stake, Team } from './types';
import { createDeck, manilhaFor, otherTeam, partnerOf, sameCard, STAKE_LADDER, teamOf } from './cards';
import type { Shuffler } from './shuffler';
import { seededShuffler } from './shuffler';
import { decideHand, resolveTrick } from './rules';

export class IllegalActionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'IllegalActionError';
  }
}

const SEATS: Seat[] = [0, 1, 2, 3];
const SEAT_COUNT = SEATS.length;
/** Re-exported from cards.ts (their home, to keep rules.ts free of a cycle with this module). */
export { otherTeam, teamOf };
const nextSeat = (seat: Seat): Seat => ((seat + 1) % SEAT_COUNT) as Seat;

/** `seat` itself when it has not folded, otherwise the next seat in play order that has not. */
function firstActiveFrom(folded: boolean[], seat: Seat): Seat {
  let s = seat;
  for (let i = 0; i < SEAT_COUNT && folded[s]; i++) s = nextSeat(s);
  return s;
}

const nextActive = (folded: boolean[], seat: Seat): Seat => firstActiveFrom(folded, nextSeat(seat));

/**
 * Who opens the next trick: the winner, or the winner's partner when the winner has folded (so the winning team
 * keeps the lead; both partners cannot be out while the hand is live). After a tie the previous leader, or the
 * next seat still in the hand when that leader folded.
 */
function nextLeader(folded: boolean[], winner: Seat | null, previousLeader: Seat): Seat {
  if (winner === null) return firstActiveFrom(folded, previousLeader);
  return folded[winner] ? partnerOf(winner) : winner;
}

/** What a state transition yields: the new hand, its events, and for a run the team that takes the points. */
type HandStep = { hand: HandState; events: GameEvent[]; runWinner?: { team: Team; points: number } };

/** Resolves the trick once every seat still in the hand has played (a folded seat's earlier play still counts). */
function closeTrickIfComplete(hand: HandState, events: GameEvent[]): HandState {
  const done = hand.trickPlays.length > 0 && SEATS.every((s) => hand.folded[s] || hand.trickPlays.some((p) => p.seat === s));
  if (!done) return hand;
  const winner = resolveTrick(hand.trickPlays, hand.manilha);
  events.push({ type: 'trickEnded', winner });
  const trickResults = [...hand.trickResults, winner === null ? null : teamOf(winner)];
  const leader = nextLeader(hand.folded, winner, hand.trickLeader);
  return { ...hand, trickPlays: [], trickResults, trickLeader: leader, turn: leader, result: decideHand(trickResults) };
}

/** Deals 3 cards per seat plus the vira; the seat after the dealer opens. */
export function dealHand(dealer: Seat, source: number | Shuffler, special: Special): HandState {
  const shuffler = typeof source === 'number' ? seededShuffler(source) : source;
  const deck = shuffler(createDeck());
  const hands = [0, 1, 2, 3].map((s) => deck.slice(s * 3, s * 3 + 3));
  const vira = deck[12] as Card;
  const first = nextSeat(dealer);
  return {
    dealer,
    vira,
    manilha: manilhaFor(vira),
    special,
    hands,
    folded: SEATS.map(() => false),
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
export function playCard(hand: HandState, seat: Seat, card: Card): HandStep {
  if (hand.result.status !== 'pending') throw new IllegalActionError('hand is over');
  if (hand.pendingBet) throw new IllegalActionError('bet pending');
  if (seat !== hand.turn) throw new IllegalActionError('not your turn');
  if (hand.folded[seat]) throw new IllegalActionError('folded');
  const idx = (hand.hands[seat] ?? []).findIndex((c) => sameCard(c, card));
  if (idx < 0) throw new IllegalActionError('card not in hand');

  const hands = hand.hands.map((h, s) => (s === seat ? h.filter((_, i) => i !== idx) : [...h]));
  const trickPlays = [...hand.trickPlays, { seat, card: { ...card } }];
  const events: GameEvent[] = [{ type: 'cardPlayed', seat, card: { ...card } }];
  const played: HandState = { ...hand, hands, trickPlays, turn: nextActive(hand.folded, seat) };
  return { hand: closeTrickIfComplete(played, events), events };
}

/**
 * A seat leaves the hand: its remaining cards are discarded (never revealed) and the others carry on.
 * Allowed at any time in a normal hand (not eleven/iron), unless a bet is pending (the team answers it instead).
 * When both seats of a team have folded the other team wins the stake in force.
 */
export function foldSeat(hand: HandState, seat: Seat): HandStep {
  if (hand.result.status !== 'pending') throw new IllegalActionError('hand is over');
  if (hand.special !== 'none') throw new IllegalActionError('cannot fold in eleven or iron hands');
  if (hand.folded[seat]) throw new IllegalActionError('already folded');
  if (hand.pendingBet) throw new IllegalActionError('bet pending');
  const folded = hand.folded.map((f, s) => f || s === seat);
  const hands = hand.hands.map((h, s) => (s === seat ? [] : [...h]));
  const events: GameEvent[] = [{ type: 'folded', seat }];
  const team = teamOf(seat);
  if (SEATS.filter((s) => teamOf(s) === team).every((s) => folded[s])) {
    const winner = otherTeam(team);
    const ended: HandState = { ...hand, folded, hands, result: { status: 'won', team: winner } };
    return { hand: ended, events, runWinner: { team: winner, points: hand.stake } };
  }
  const turn = hand.turn === seat ? nextActive(folded, seat) : hand.turn;
  const opensTrick = hand.trickPlays.length === 0 && hand.trickLeader === seat;
  const trickLeader = opensTrick ? nextActive(folded, seat) : hand.trickLeader;
  return { hand: closeTrickIfComplete({ ...hand, folded, hands, turn, trickLeader }, events), events };
}

const nextStake = (stake: Stake): Stake | undefined => STAKE_LADDER[STAKE_LADDER.indexOf(stake) + 1];

/** Proposes the next stake on the ladder. Only on the seat's turn; throws IllegalActionError otherwise. */
export function requestBet(hand: HandState, seat: Seat): HandStep {
  if (hand.result.status !== 'pending') throw new IllegalActionError('hand is over');
  if (hand.betsLocked) throw new IllegalActionError('bets locked');
  if (hand.pendingBet) throw new IllegalActionError('bet pending');
  if (seat !== hand.turn) throw new IllegalActionError('not your turn');
  if (hand.folded[seat]) throw new IllegalActionError('folded');
  if (hand.lastRaiserTeam === teamOf(seat)) throw new IllegalActionError('your team raised last');
  const proposed = nextStake(hand.stake);
  if (proposed === undefined) throw new IllegalActionError('stake already at maximum');
  const pendingBet = { requester: seat, toTeam: otherTeam(teamOf(seat)), proposed };
  return { hand: { ...hand, pendingBet }, events: [{ type: 'betRequested', seat, stake: proposed }] };
}

/** Answers the pending bet. A run ends the hand and reports who wins and how many points. */
export function respondBet(
  hand: HandState,
  seat: Seat,
  response: 'accept' | 'raise' | 'run',
): HandStep {
  const bet = hand.pendingBet;
  if (hand.result.status !== 'pending') throw new IllegalActionError('hand is over');
  if (!bet) throw new IllegalActionError('no bet pending');
  if (teamOf(seat) !== bet.toTeam) throw new IllegalActionError('not your bet to answer');
  if (hand.folded[seat]) throw new IllegalActionError('folded');
  const requesterTeam = teamOf(bet.requester);

  if (response === 'accept') {
    return {
      hand: { ...hand, stake: bet.proposed, lastRaiserTeam: requesterTeam, pendingBet: null },
      events: [{ type: 'betAccepted', stake: bet.proposed }],
    };
  }
  if (response === 'raise') {
    const proposed = nextStake(bet.proposed);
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
