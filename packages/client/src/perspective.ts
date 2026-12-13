import type { Action, GameEvent, PlayerView, Seat, Team, TrickResult } from '@truco/engine';

/**
 * Seat perspective: the player at server seat `viewer` is shown at screen seat 0 and on screen
 * team 0, so the UI (which assumes the human is seat 0 / team 0) works unchanged.
 */
export const screenSeat = (seat: Seat, viewer: Seat): Seat => ((seat - viewer + 4) % 4) as Seat;
export const serverSeat = (screen: Seat, viewer: Seat): Seat => ((screen + viewer) % 4) as Seat;
/** Self-inverse: the viewer's team becomes team 0. */
export const screenTeam = (team: Team, viewer: Seat): Team => ((team + viewer) % 2) as Team;

const teamOrNull = (t: Team | null, viewer: Seat): Team | null => (t === null ? null : screenTeam(t, viewer));
const seatOrNull = (s: Seat | null, viewer: Seat): Seat | null => (s === null ? null : screenSeat(s, viewer));
const scoresToScreen = (s: [number, number], viewer: Seat): [number, number] =>
  viewer % 2 === 0 ? [s[0], s[1]] : [s[1], s[0]];
/** Rotates a seat-indexed array: out[screen] = items[server]. */
const rotate = <T>(items: readonly T[], viewer: Seat): T[] =>
  items.map((_, screen) => items[serverSeat(screen as Seat, viewer)] as T);

function seatedActionTo(action: Action, map: (seat: Seat) => Seat): Action {
  return action.type === 'nextHand' ? action : { ...action, seat: map(action.seat) };
}

export function viewToScreen(view: PlayerView): PlayerView {
  const viewer = view.seat;
  return {
    ...view,
    seat: 0,
    scores: scoresToScreen(view.scores, viewer),
    turn: seatOrNull(view.turn, viewer),
    folded: rotate(view.folded, viewer),
    hands: rotate(view.hands, viewer),
    handSizes: rotate(view.handSizes, viewer),
    table: view.table.map((p) => ({ ...p, seat: screenSeat(p.seat, viewer) })),
    trickResults: view.trickResults.map((t): TrickResult => teamOrNull(t, viewer)),
    pendingBet: view.pendingBet
      ? {
          ...view.pendingBet,
          requester: screenSeat(view.pendingBet.requester, viewer),
          toTeam: screenTeam(view.pendingBet.toTeam, viewer),
        }
      : null,
    legal: view.legal.map((a) => seatedActionTo(a, (s) => screenSeat(s, viewer))),
    winner: teamOrNull(view.winner, viewer),
  };
}

export function eventToScreen(event: GameEvent, viewer: Seat): GameEvent {
  switch (event.type) {
    case 'handStarted':
      return {
        ...event,
        dealer: screenSeat(event.dealer, viewer),
        hands: rotate(event.hands, viewer),
        scores: scoresToScreen(event.scores, viewer),
        elevenTeam: teamOrNull(event.elevenTeam, viewer),
      };
    case 'elevenDecision':
      return { ...event, team: screenTeam(event.team, viewer) };
    case 'cardPlayed':
    case 'folded':
    case 'betRequested':
    case 'betRaised':
      return { ...event, seat: screenSeat(event.seat, viewer) };
    case 'trickEnded':
      return { ...event, winner: seatOrNull(event.winner, viewer) };
    case 'betAccepted':
      return event;
    case 'handEnded':
      return { ...event, winner: teamOrNull(event.winner, viewer), scores: scoresToScreen(event.scores, viewer) };
    case 'matchEnded':
      return { ...event, winner: screenTeam(event.winner, viewer) };
    default: {
      const unhandled: never = event;
      throw new Error(`eventToScreen: unhandled event ${JSON.stringify(unhandled)}`);
    }
  }
}

/** Takes an action chosen on screen back to server seats. */
export function actionToServer(action: Action, viewer: Seat): Action {
  return seatedActionTo(action, (s) => serverSeat(s, viewer));
}
