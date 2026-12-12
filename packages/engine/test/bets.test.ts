import { describe, expect, it } from 'vitest';
import { IllegalActionError, playCard, requestBet, respondBet } from '../src/index';
import type { Card, HandState, Seat } from '../src/index';

const c = (rank: Card['rank'], suit: Card['suit']): Card => ({ rank, suit });

/** Hand with seat 0 to act, nothing played, stake 1. */
function base(over: Partial<HandState> = {}): HandState {
  return {
    dealer: 3,
    vira: c('K', 'clubs'),
    manilha: 'A',
    special: 'none',
    hands: [[c('Q', 'clubs')], [c('J', 'clubs')], [c('K', 'hearts')], [c('Q', 'diamonds')]],
    folded: [false, false, false, false],
    turn: 0,
    trickLeader: 0,
    trickPlays: [],
    trickResults: [],
    stake: 1,
    lastRaiserTeam: null,
    betsLocked: false,
    pendingBet: null,
    result: { status: 'pending' },
    ...over,
  };
}

describe('bet ladder', () => {
  it('climbs 1 -> 3 -> 6 -> 9 -> 12 alternating teams', () => {
    let h = base();
    let r = requestBet(h, 0);
    expect(r.events).toEqual([{ type: 'betRequested', seat: 0, stake: 3 }]);
    expect(r.hand.pendingBet).toEqual({ requester: 0, toTeam: 1, proposed: 3 });
    h = respondBet(r.hand, 1, 'accept').hand;
    expect(h.stake).toBe(3);
    expect(h.pendingBet).toBeNull();
    expect(h.lastRaiserTeam).toBe(0);

    h = { ...h, turn: 1 };
    h = respondBet(requestBet(h, 1).hand, 0, 'accept').hand;
    expect(h.stake).toBe(6);
    expect(h.lastRaiserTeam).toBe(1);

    h = { ...h, turn: 2 };
    h = respondBet(requestBet(h, 2).hand, 3, 'accept').hand;
    expect(h.stake).toBe(9);

    h = { ...h, turn: 3 };
    r = respondBet(requestBet(h, 3).hand, 0, 'accept');
    expect(r.events).toEqual([{ type: 'betAccepted', stake: 12 }]);
    expect(r.hand.stake).toBe(12);
  });

  it('does not mutate the input state', () => {
    const h = base();
    const snap = structuredClone(h);
    requestBet(h, 0);
    expect(h).toEqual(snap);
  });
});

describe('requestBet validation', () => {
  it('rejects at stake 12', () => {
    expect(() => requestBet(base({ stake: 12, lastRaiserTeam: 1 }), 0)).toThrow(IllegalActionError);
  });
  it('rejects by the team that raised last', () => {
    expect(() => requestBet(base({ stake: 3, lastRaiserTeam: 0 }), 0)).toThrow(IllegalActionError);
  });
  it('rejects out of turn', () => {
    expect(() => requestBet(base(), 1)).toThrow(IllegalActionError);
  });
  it('rejects when bets are locked', () => {
    expect(() => requestBet(base({ betsLocked: true }), 0)).toThrow(IllegalActionError);
  });
  it('rejects with a pending bet', () => {
    const h = requestBet(base(), 0).hand;
    expect(() => requestBet(h, 0)).toThrow(IllegalActionError);
  });
  it('rejects when the hand is over', () => {
    expect(() => requestBet(base({ result: { status: 'won', team: 0 } }), 0)).toThrow(IllegalActionError);
  });
});

describe('respondBet', () => {
  it('rejects a seat of the wrong team', () => {
    const h = requestBet(base(), 0).hand;
    expect(() => respondBet(h, 0, 'accept')).toThrow(IllegalActionError);
    expect(() => respondBet(h, 2, 'run')).toThrow(IllegalActionError);
  });
  it('rejects a repeated accept without changing state', () => {
    const h = respondBet(requestBet(base(), 0).hand, 1, 'accept').hand;
    const snap = structuredClone(h);
    expect(() => respondBet(h, 1, 'accept')).toThrow(IllegalActionError);
    expect(h).toEqual(snap);
  });
  it('raise from 3 proposes 6 to the other team', () => {
    const h = requestBet(base(), 0).hand;
    const r = respondBet(h, 3, 'raise');
    expect(r.events).toEqual([{ type: 'betRaised', seat: 3, stake: 6 }]);
    expect(r.hand.pendingBet).toEqual({ requester: 3, toTeam: 0, proposed: 6 });
    expect(r.hand.stake).toBe(3);
    const acc = respondBet(r.hand, 2, 'accept').hand;
    expect(acc.stake).toBe(6);
    expect(acc.lastRaiserTeam).toBe(1);
  });
  it('raise over a request of 12 throws', () => {
    const h = base({ stake: 9, lastRaiserTeam: 1, turn: 0 });
    const p = requestBet(h, 0).hand;
    expect(p.pendingBet?.proposed).toBe(12);
    expect(() => respondBet(p, 1, 'raise')).toThrow(IllegalActionError);
  });
  it('run before truco gives 1 point to the requester team', () => {
    const r = respondBet(requestBet(base(), 0).hand, 1, 'run');
    expect(r.runWinner).toEqual({ team: 0, points: 1 });
    expect(r.hand.result).toEqual({ status: 'won', team: 0 });
    expect(r.hand.pendingBet).toBeNull();
  });
  it('run before nove gives 6 points', () => {
    const h = base({ stake: 6, lastRaiserTeam: 0, turn: 1 });
    const r = respondBet(requestBet(h, 1).hand, 0, 'run');
    expect(r.runWinner).toEqual({ team: 1, points: 6 });
    expect(r.hand.result).toEqual({ status: 'won', team: 1 });
  });
  it('run after a raise pays the raiser the stake the raise implicitly accepted', () => {
    const raised = respondBet(requestBet(base(), 0).hand, 1, 'raise').hand;
    const r = respondBet(raised, 0, 'run');
    expect(r.runWinner).toEqual({ team: 1, points: 3 });
  });
  it('run after 3 -> 6 -> 9 pays the raiser 6', () => {
    const six = respondBet(requestBet(base(), 0).hand, 1, 'raise').hand;
    const nine = respondBet(six, 0, 'raise').hand;
    expect(nine.pendingBet).toEqual({ requester: 0, toTeam: 1, proposed: 9 });
    const r = respondBet(nine, 1, 'run');
    expect(r.runWinner).toEqual({ team: 0, points: 6 });
  });
  it('rejects a response without a pending bet', () => {
    expect(() => respondBet(base(), 1, 'accept')).toThrow(IllegalActionError);
  });
});

describe('playCard with pending bet', () => {
  it('throws', () => {
    const h = requestBet(base(), 0).hand;
    expect(() => playCard(h, 0 as Seat, c('Q', 'clubs'))).toThrow(IllegalActionError);
  });
});
