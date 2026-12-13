import type { Card, GameEvent, Play, PlayerView, Seat, Stake, TrickResult } from '@truco/engine';

/** One seat's hand as shown on screen: `cards` is null when it is face-down for this viewer. */
export interface DisplayHand {
  cards: Card[] | null;
  size: number;
}

/**
 * What is on screen right now. It advances event by event (so animations stay in sync) and is only
 * rebuilt from a PlayerView when the event queue is idle and the two disagree.
 */
export interface DisplayState {
  hands: DisplayHand[];
  /** Seats that left the current hand (their badge shows "Correu"). */
  folded: boolean[];
  vira: Card | null;
  scores: [number, number];
  stake: Stake;
  /** Stake currently proposed and not yet answered (null when no bet is pending). */
  proposed: Stake | null;
  trickResults: TrickResult[];
  table: Play[];
}

const sameCard = (a: Card, b: Card): boolean => a.rank === b.rank && a.suit === b.suit;

const noneFolded = (): boolean[] => [false, false, false, false];

export function emptyDisplay(): DisplayState {
  return {
    hands: [0, 1, 2, 3].map(() => ({ cards: null, size: 0 })),
    folded: noneFolded(),
    vira: null,
    scores: [0, 0],
    stake: 1,
    proposed: null,
    trickResults: [],
    table: [],
  };
}

function removeFromHand(hand: DisplayHand, card: Card): DisplayHand {
  if (!hand.cards) return { cards: null, size: Math.max(0, hand.size - 1) };
  const i = hand.cards.findIndex((c) => sameCard(c, card));
  const cards = i >= 0 ? hand.cards.filter((_, j) => j !== i) : hand.cards.slice(0, -1);
  return { cards, size: cards.length };
}

/** Pure reducer: the display state after `event` has been (or is being) animated. */
export function applyEvent(s: DisplayState, e: GameEvent): DisplayState {
  switch (e.type) {
    case 'handStarted':
      return {
        hands: e.hands.map((h) => ({ cards: h ? h.map((c) => ({ ...c })) : null, size: h ? h.length : 3 })),
        folded: noneFolded(),
        vira: { ...e.vira },
        scores: [e.scores[0], e.scores[1]],
        stake: 1,
        proposed: null,
        trickResults: [],
        table: [],
      };
    case 'cardPlayed':
      return {
        ...s,
        hands: s.hands.map((h, seat) => (seat === e.seat ? removeFromHand(h, e.card) : h)),
        table: [...s.table, { seat: e.seat, card: { ...e.card } }],
      };
    case 'folded':
      // The runner's cards leave the screen without being revealed: an empty hand, whatever was visible before.
      return {
        ...s,
        hands: s.hands.map((h, seat) => (seat === e.seat ? { cards: h.cards ? [] : null, size: 0 } : h)),
        folded: s.folded.map((f, seat) => f || seat === e.seat),
      };
    case 'trickEnded':
      return {
        ...s,
        table: [],
        trickResults: [...s.trickResults, e.winner === null ? null : ((e.winner % 2) as 0 | 1)],
      };
    case 'betRequested':
      return { ...s, proposed: e.stake };
    case 'betRaised':
      // A raise implicitly accepts the previously proposed stake, then proposes the new one.
      return { ...s, stake: s.proposed ?? s.stake, proposed: e.stake };
    case 'betAccepted':
      return { ...s, stake: e.stake, proposed: null };
    case 'handEnded':
      return { ...s, scores: [e.scores[0], e.scores[1]], stake: 1, proposed: null, table: [] };
    default:
      return s; // elevenDecision (dialog only), matchEnded: nothing to track
  }
}

const inPlay = (view: PlayerView): boolean => view.phase === 'inHand' || view.phase === 'elevenDecision';

/** Display state equivalent to a view (used to (re)build the screen from scratch). */
export function fromView(view: PlayerView): DisplayState {
  return {
    hands: [0, 1, 2, 3].map((seat) => {
      const cards = view.hands[seat] ?? null;
      return { cards: cards ? cards.map((c) => ({ ...c })) : null, size: cards ? cards.length : (view.handSizes[seat] ?? 0) };
    }),
    folded: [0, 1, 2, 3].map((seat) => view.folded[seat] ?? false),
    vira: view.vira ? { ...view.vira } : null,
    scores: [view.scores[0], view.scores[1]],
    stake: inPlay(view) ? view.stake : 1,
    proposed: inPlay(view) ? (view.pendingBet?.proposed ?? null) : null,
    trickResults: [...view.trickResults],
    table: view.table.map((p) => ({ seat: p.seat as Seat, card: { ...p.card } })),
  };
}

/** True when the screen already shows what `view` describes (so no rebuild is needed). */
export function matchesView(s: DisplayState, view: PlayerView): boolean {
  if (s.scores[0] !== view.scores[0] || s.scores[1] !== view.scores[1]) return false;
  if (JSON.stringify(s.trickResults) !== JSON.stringify(view.trickResults)) return false;
  for (let seat = 0; seat < 4; seat++) {
    if (s.folded[seat] !== (view.folded[seat] ?? false)) return false;
    const mine = s.hands[seat]!;
    const theirs = view.hands[seat] ?? null;
    const size = theirs ? theirs.length : (view.handSizes[seat] ?? 0);
    if (mine.size !== size) return false;
    if (theirs && mine.cards && JSON.stringify(theirs) !== JSON.stringify(mine.cards)) return false;
    if (theirs && !mine.cards && size > 0) return false;
    if (!theirs && mine.cards && size > 0) return false;
  }
  if (!inPlay(view)) return true;
  if (s.stake !== view.stake) return false;
  if (s.proposed !== (view.pendingBet?.proposed ?? null)) return false;
  if (JSON.stringify(s.vira) !== JSON.stringify(view.vira)) return false;
  return (
    s.table.length === view.table.length &&
    s.table.every((p, i) => p.seat === view.table[i]!.seat && sameCard(p.card, view.table[i]!.card))
  );
}
