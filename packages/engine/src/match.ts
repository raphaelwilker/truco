import type { Action, GameEvent, MatchState, Seat, Team } from './types';
import { IllegalActionError, dealHand, foldSeat, playCard, requestBet, respondBet } from './hand';
import { otherTeam, SEAT_COUNT, teamOf, WIN_SCORE } from './cards';
import type { Shuffler } from './shuffler';
import { seededShuffler } from './shuffler';

export interface MatchDeps { shuffler?: Shuffler }

/** Deals a hand for the given scores/dealer; flags eleven and iron hands. */
function startHand(
  base: Pick<MatchState, 'seed' | 'handNumber' | 'scores' | 'dealer'>,
  deps: MatchDeps = {},
): { state: MatchState; events: GameEvent[] } {
  const [a, b] = base.scores;
  const special = a === 11 && b === 11 ? 'iron' : a === 11 || b === 11 ? 'eleven' : 'none';
  const elevenTeam: Team | null = special === 'eleven' ? (a === 11 ? 0 : 1) : null;
  const hand = dealHand(base.dealer, deps.shuffler ?? seededShuffler(base.seed + base.handNumber), special);
  const events: GameEvent[] = [
    {
      type: 'handStarted',
      dealer: hand.dealer,
      vira: { ...hand.vira },
      manilha: hand.manilha,
      special,
      hands: hand.hands.map((h) => h.map((c) => ({ ...c }))),
      scores: [a, b],
      elevenTeam,
    },
  ];
  if (elevenTeam !== null) events.push({ type: 'elevenDecision', team: elevenTeam });
  const state: MatchState = {
    ...base,
    scores: [a, b],
    phase: elevenTeam !== null ? 'elevenDecision' : 'inHand',
    hand,
    elevenTeam,
    lastHand: null,
    winner: null,
  };
  return { state, events };
}

/** Without a shuffler every deal is seeded from `seed`; with one, `seed` is unused and may be omitted. */
export type CreateMatchOptions = { initialScores?: [number, number] } & (
  | { seed: number; shuffler?: Shuffler }
  | { seed?: number; shuffler: Shuffler }
);

const UNSEEDED = 0;

export function createMatch(opts: CreateMatchOptions): { state: MatchState; events: GameEvent[] } {
  const [a, b] = opts.initialScores ?? [0, 0];
  const seed = opts.seed ?? UNSEEDED;
  return startHand({ seed, handNumber: 1, scores: [a, b], dealer: 3 }, { shuffler: opts.shuffler });
}

/** Scores a finished hand and moves to handOver or matchOver. */
function endHand(
  state: MatchState,
  winner: Team | null,
  points: number,
  reason: 'tricks' | 'run' | 'elevenRun',
  events: GameEvent[],
): { state: MatchState; events: GameEvent[] } {
  const scores: [number, number] = [state.scores[0], state.scores[1]];
  if (winner !== null) scores[winner] += points;
  const out = [...events, { type: 'handEnded', winner, points, reason, scores } as GameEvent];
  const next: MatchState = { ...state, scores, lastHand: { winner, points, reason }, phase: 'handOver' };
  const champion = scores.findIndex((s) => s >= WIN_SCORE);
  if (champion >= 0) {
    next.phase = 'matchOver';
    next.winner = champion as Team;
    out.push({ type: 'matchEnded', winner: champion as Team });
  }
  return { state: next, events: out };
}

/** After a hand action: close the hand if it has been decided. */
function settle(
  state: MatchState,
  hand: NonNullable<MatchState['hand']>,
  events: GameEvent[],
  run?: { team: Team; points: number },
): { state: MatchState; events: GameEvent[] } {
  const next: MatchState = { ...state, hand };
  if (hand.result.status === 'pending') return { state: next, events };
  if (run) return endHand(next, run.team, run.points, 'run', events);
  if (hand.result.status === 'won') return endHand(next, hand.result.team, hand.stake, 'tricks', events);
  return endHand(next, null, 0, 'tricks', events);
}

export function reduce(state: MatchState, action: Action, deps: MatchDeps = {}): { state: MatchState; events: GameEvent[] } {
  if (state.phase === 'matchOver') throw new IllegalActionError('match is over');
  const hand = state.hand;
  switch (action.type) {
    case 'nextHand': {
      if (state.phase !== 'handOver') throw new IllegalActionError('hand not over');
      return startHand({
        seed: state.seed,
        handNumber: state.handNumber + 1,
        scores: state.scores,
        dealer: ((state.dealer + 1) % SEAT_COUNT) as Seat,
      }, deps);
    }
    case 'decideEleven': {
      if (state.phase !== 'elevenDecision' || !hand || state.elevenTeam === null) {
        throw new IllegalActionError('no eleven decision pending');
      }
      if (teamOf(action.seat) !== state.elevenTeam) throw new IllegalActionError('not the eleven team');
      if (action.play) {
        return {
          state: { ...state, phase: 'inHand', hand: { ...hand, stake: 3, betsLocked: true } },
          events: [],
        };
      }
      const winner = otherTeam(state.elevenTeam);
      const done: MatchState = { ...state, hand: { ...hand, result: { status: 'won', team: winner } } };
      return endHand(done, winner, 1, 'elevenRun', []);
    }
    case 'play':
    case 'playBlind':
    case 'requestBet':
    case 'fold':
    case 'respondBet': {
      if (state.phase !== 'inHand' || !hand) throw new IllegalActionError('no hand in progress');
      if (action.type === 'play' || action.type === 'playBlind') {
        let card;
        if (action.type === 'play') {
          if (hand.special === 'iron') throw new IllegalActionError('iron hand: play blind');
          card = action.card;
        } else {
          if (hand.special !== 'iron') throw new IllegalActionError('blind play only in iron hands');
          card = hand.hands[action.seat]?.[action.slot];
          if (!card) throw new IllegalActionError('no such slot');
        }
        const r = playCard(hand, action.seat, card);
        return settle(state, r.hand, r.events);
      }
      if (action.type === 'fold') {
        const r = foldSeat(hand, action.seat);
        return settle(state, r.hand, r.events, r.runWinner);
      }
      if (action.type === 'requestBet') {
        const r = requestBet(hand, action.seat);
        return settle(state, r.hand, r.events);
      }
      const r = respondBet(hand, action.seat, action.response);
      return settle(state, r.hand, r.events, r.runWinner);
    }
    default: {
      const unknown: never = action;
      throw new IllegalActionError(`unknown action ${JSON.stringify(unknown)}`);
    }
  }
}
