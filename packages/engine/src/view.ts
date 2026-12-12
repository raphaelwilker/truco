import type { Action, Card, GameEvent, MatchState, PlayerView, Seat, Special, Team } from './types';
import { IllegalActionError, foldSeat, requestBet, respondBet } from './hand';

const SEATS: Seat[] = [0, 1, 2, 3];

/** Which seats' cards `seat` may see: own hand, plus the partner on an eleven hand for the eleven team. */
function canSee(seat: Seat, target: Seat, special: Special, elevenTeam: Team | null): boolean {
  if (special === 'iron') return false;
  if (target === seat) return true;
  return special === 'eleven' && elevenTeam === seat % 2 && target === (seat + 2) % 4;
}

const allowed = (fn: () => unknown): boolean => {
  try {
    fn();
    return true;
  } catch (e) {
    if (e instanceof IllegalActionError) return false;
    throw e;
  }
};

export function legalActions(state: MatchState, seat: Seat): Action[] {
  const hand = state.hand;
  if (state.phase === 'handOver') return [{ type: 'nextHand' }];
  if (state.phase === 'elevenDecision') {
    return state.elevenTeam === seat % 2
      ? [{ type: 'decideEleven', seat, play: true }, { type: 'decideEleven', seat, play: false }]
      : [];
  }
  if (state.phase !== 'inHand' || !hand || hand.result.status !== 'pending') return [];
  if (hand.pendingBet) {
    return (['accept', 'raise', 'run'] as const)
      .filter((response) => allowed(() => respondBet(hand, seat, response)))
      .map((response) => ({ type: 'respondBet', seat, response }));
  }
  const fold: Action[] = allowed(() => foldSeat(hand, seat)) ? [{ type: 'fold', seat }] : [];
  if (hand.turn !== seat) return fold;
  const mine = hand.hands[seat] ?? [];
  const actions: Action[] =
    hand.special === 'iron'
      ? mine.map((_, slot) => ({ type: 'playBlind', seat, slot }))
      : mine.map((card) => ({ type: 'play', seat, card: { ...card } }));
  if (allowed(() => requestBet(hand, seat))) actions.push({ type: 'requestBet', seat });
  return [...actions, ...fold];
}

export function viewFor(state: MatchState, seat: Seat): PlayerView {
  const hand = state.hand;
  const special = hand?.special ?? 'none';
  const live = state.phase === 'inHand' && hand !== null && hand.result.status === 'pending';
  return {
    seat,
    phase: state.phase,
    scores: [state.scores[0], state.scores[1]],
    special,
    vira: hand ? { ...hand.vira } : null,
    manilha: hand?.manilha ?? null,
    turn: live ? hand.turn : null,
    folded: SEATS.map((s) => hand?.folded[s] ?? false),
    hands: SEATS.map((s) =>
      hand && canSee(seat, s, special, state.elevenTeam) ? (hand.hands[s] ?? []).map((c) => ({ ...c })) : null,
    ),
    handSizes: SEATS.map((s) => hand?.hands[s]?.length ?? 0),
    table: hand ? hand.trickPlays.map((p) => ({ seat: p.seat, card: { ...p.card } })) : [],
    trickResults: hand ? [...hand.trickResults] : [],
    stake: hand?.stake ?? 1,
    pendingBet: hand?.pendingBet ? { ...hand.pendingBet } : null,
    legal: legalActions(state, seat),
    winner: state.winner,
  };
}

/** Strips information `seat` may not see. Default-deny: every event type must be handled explicitly. */
export function filterEvent(event: GameEvent, seat: Seat): GameEvent {
  switch (event.type) {
    case 'handStarted': {
      const elevenTeam: Team | null = event.special === 'eleven' ? (event.scores[0] === 11 ? 0 : 1) : null;
      const hands = event.hands.map((h, s): Card[] | null =>
        h && canSee(seat, s as Seat, event.special, elevenTeam) ? h.map((c) => ({ ...c })) : null,
      );
      return { ...event, hands };
    }
    case 'elevenDecision':
    case 'folded':
    case 'cardPlayed':
    case 'trickEnded':
    case 'betRequested':
    case 'betRaised':
    case 'betAccepted':
    case 'handEnded':
    case 'matchEnded':
      return event;
    default: {
      const unhandled: never = event;
      throw new Error(`filterEvent: unhandled event ${JSON.stringify(unhandled)}`);
    }
  }
}
