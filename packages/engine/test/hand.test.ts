import { describe, expect, it } from 'vitest';
import { IllegalActionError, createDeck, dealHand, manilhaFor, playCard, seededShuffler } from '../src/index';
import type { Card, HandState, Seat } from '../src/index';

const c = (rank: Card['rank'], suit: Card['suit']): Card => ({ rank, suit });
const key = (card: Card) => `${card.rank}-${card.suit}`;

/** Hand with manilha 'A' (vira K) and fixed cards, seat 0 opens. */
function fixed(hands: Card[][], dealer: Seat = 3): HandState {
  const vira = c('K', 'clubs');
  const all = [vira, ...hands.flat()].map(key);
  if (new Set(all).size !== all.length) throw new Error('invalid fixture: duplicate card (vira included)');
  return {
    dealer,
    vira,
    manilha: 'A',
    special: 'none',
    hands,
    folded: [false, false, false, false],
    turn: ((dealer + 1) % 4) as Seat,
    trickLeader: ((dealer + 1) % 4) as Seat,
    trickPlays: [],
    trickResults: [],
    stake: 1,
    lastRaiserTeam: null,
    betsLocked: false,
    pendingBet: null,
    result: { status: 'pending' },
  };
}

describe('dealHand', () => {
  it('is deterministic for the same seed', () => {
    expect(dealHand(3, seededShuffler(42), 'none')).toEqual(dealHand(3, seededShuffler(42), 'none'));
  });

  it('deals 12 distinct cards plus a distinct vira, turn after dealer', () => {
    for (const dealer of [0, 1, 2, 3] as Seat[]) {
      const h = dealHand(dealer, seededShuffler(7), 'none');
      expect(h.hands.map((x) => x.length)).toEqual([3, 3, 3, 3]);
      const all = [...h.hands.flat(), h.vira].map(key);
      expect(new Set(all).size).toBe(13);
      expect(h.turn).toBe((dealer + 1) % 4);
      expect(h.trickLeader).toBe((dealer + 1) % 4);
      expect(h.stake).toBe(1);
      expect(h.result).toEqual({ status: 'pending' });
      expect(h.manilha).toBe(manilhaFor(h.vira));
    }
  });

  it('locks bets only for iron hands', () => {
    expect(dealHand(0, seededShuffler(1), 'iron').betsLocked).toBe(true);
    expect(dealHand(0, seededShuffler(1), 'none').betsLocked).toBe(false);
    expect(dealHand(0, seededShuffler(1), 'eleven').betsLocked).toBe(false);
  });

  it('vira 3 wraps around: Q is the manilha', () => {
    let found: HandState | null = null;
    for (let seed = 0; seed < 500 && !found; seed++) {
      const h = dealHand(0, seededShuffler(seed), 'none');
      if (h.vira.rank === '3') found = h;
    }
    expect(found).not.toBeNull();
    expect(found?.manilha).toBe('Q');
  });

  it('uses the whole deck sizes', () => {
    expect(createDeck()).toHaveLength(24);
  });
});

describe('playCard', () => {
  const hands = (): Card[][] => [
    [c('Q', 'clubs'), c('J', 'clubs'), c('K', 'hearts')],
    [c('A', 'hearts'), c('J', 'hearts'), c('Q', 'hearts')],
    [c('Q', 'spades'), c('J', 'spades'), c('K', 'spades')],
    [c('K', 'diamonds'), c('2', 'diamonds'), c('3', 'diamonds')],
  ];

  it('rejects play out of turn', () => {
    const h = fixed(hands());
    expect(() => playCard(h, 2, c('Q', 'spades'))).toThrow(IllegalActionError);
  });

  it('rejects a card not in hand', () => {
    const h = fixed(hands());
    expect(() => playCard(h, 0, c('3', 'clubs'))).toThrow(IllegalActionError);
  });

  it('rejects play with a pending bet', () => {
    const h = { ...fixed(hands()), pendingBet: { requester: 1 as Seat, toTeam: 0 as const, proposed: 3 as const } };
    expect(() => playCard(h, 0, c('Q', 'clubs'))).toThrow(IllegalActionError);
  });

  it('removes the card, passes the turn, and does not mutate the input', () => {
    const h = fixed(hands());
    const snapshot = structuredClone(h);
    const r = playCard(h, 0, c('Q', 'clubs'));
    expect(h).toEqual(snapshot);
    expect(r.hand.hands[0]).toHaveLength(2);
    expect(r.hand.turn).toBe(1);
    expect(r.hand.trickPlays).toEqual([{ seat: 0, card: c('Q', 'clubs') }]);
    expect(r.events).toEqual([{ type: 'cardPlayed', seat: 0, card: c('Q', 'clubs') }]);
  });

  it('ends the trick with the strongest card, who opens the next', () => {
    let h = fixed(hands());
    const plays: [Seat, Card][] = [
      [0, c('Q', 'clubs')],
      [1, c('A', 'hearts')], // manilha
      [2, c('Q', 'spades')],
      [3, c('K', 'diamonds')],
    ];
    let events: unknown[] = [];
    for (const [s, card] of plays) ({ hand: h, events } = playCard(h, s, card));
    expect(events).toContainEqual({ type: 'trickEnded', winner: 1 });
    expect(h.trickResults).toEqual([1]);
    expect(h.trickPlays).toEqual([]);
    expect(h.turn).toBe(1);
    expect(h.trickLeader).toBe(1);
    expect(h.result).toEqual({ status: 'pending' });
  });

  it('opposing tied trick: winner null and the leader opens again', () => {
    const hs = hands();
    hs[0] = [c('K', 'diamonds'), c('J', 'clubs'), c('Q', 'hearts')];
    hs[1] = [c('K', 'hearts'), c('J', 'hearts'), c('Q', 'diamonds')];
    hs[2] = [c('Q', 'spades'), c('K', 'spades'), c('J', 'spades')];
    hs[3] = [c('J', 'diamonds'), c('2', 'diamonds'), c('3', 'diamonds')];
    let h = fixed(hs);
    let events: unknown[] = [];
    // seat 0 opens: K vs K (opposing) -> tie
    for (const [s, card] of [
      [0, c('K', 'diamonds')],
      [1, c('K', 'hearts')],
      [2, c('Q', 'spades')],
      [3, c('J', 'diamonds')],
    ] as [Seat, Card][]) ({ hand: h, events } = playCard(h, s, card));
    expect(events).toContainEqual({ type: 'trickEnded', winner: null });
    expect(h.trickResults).toEqual([null]);
    expect(h.turn).toBe(0);
    expect(h.trickLeader).toBe(0);
  });

  it('partners tied on top: that team wins and the first of them leads next', () => {
    const hs = hands();
    hs[0] = [c('Q', 'clubs'), c('J', 'clubs'), c('J', 'hearts')];
    hs[1] = [c('K', 'hearts'), c('J', 'diamonds'), c('Q', 'hearts')];
    hs[2] = [c('Q', 'spades'), c('Q', 'diamonds'), c('J', 'spades')];
    hs[3] = [c('K', 'spades'), c('2', 'diamonds'), c('3', 'diamonds')];
    let h = fixed(hs);
    let events: unknown[] = [];
    for (const [s, card] of [
      [0, c('Q', 'clubs')],
      [1, c('K', 'hearts')],
      [2, c('Q', 'spades')],
      [3, c('K', 'spades')],
    ] as [Seat, Card][]) ({ hand: h, events } = playCard(h, s, card));
    expect(events).toContainEqual({ type: 'trickEnded', winner: 1 });
    expect(h.trickResults).toEqual([1]);
    expect(h.turn).toBe(1);
    expect(h.trickLeader).toBe(1);
  });

  it('two tricks by the same team end the hand and block more plays', () => {
    const hs: Card[][] = [
      [c('A', 'clubs'), c('A', 'diamonds'), c('Q', 'hearts')],
      [c('Q', 'clubs'), c('J', 'clubs'), c('K', 'hearts')],
      [c('J', 'spades'), c('K', 'spades'), c('Q', 'spades')],
      [c('K', 'diamonds'), c('2', 'diamonds'), c('3', 'diamonds')],
    ];
    let h = fixed(hs);
    let events: { type: string }[] = [];
    const round = (cards: [Seat, Card][]) => {
      for (const [s, card] of cards) ({ hand: h, events } = playCard(h, s, card));
    };
    round([
      [0, c('A', 'clubs')],
      [1, c('Q', 'clubs')],
      [2, c('J', 'spades')],
      [3, c('K', 'diamonds')],
    ]);
    expect(h.result).toEqual({ status: 'pending' });
    round([
      [0, c('A', 'diamonds')],
      [1, c('J', 'clubs')],
      [2, c('K', 'spades')],
      [3, c('2', 'diamonds')],
    ]);
    expect(h.result).toEqual({ status: 'won', team: 0 });
    expect(events.some((e) => e.type === 'trickEnded')).toBe(true);
    expect(() => playCard(h, h.turn, h.hands[h.turn]![0]!)).toThrow(IllegalActionError);
  });
});
