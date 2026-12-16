import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMatch, manilhaSuitsIn, type GameEvent, type PlayerView, type Suit } from '@truco/engine';
import { LocalTransport } from '../src/localTransport';

type Update = { view: PlayerView; events: GameEvent[] };

/** The first legal action that plays on: neither a fold nor the hand-over `nextHand`. */
const nonFoldAction = (view: PlayerView) => view.legal.find((a) => a.type !== 'nextHand' && a.type !== 'fold');

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('LocalTransport', () => {
  it('start() delivers handStarted with only the human hand visible', () => {
    const t = new LocalTransport({ seed: 1, botDelayMs: 0 });
    const updates: Update[] = [];
    t.onUpdate((u) => updates.push(u));
    t.start();
    expect(updates).toHaveLength(1);
    const started = updates[0]!.events.find((e) => e.type === 'handStarted');
    expect(started).toBeDefined();
    if (started?.type !== 'handStarted') throw new Error('unreachable');
    expect(started.hands[0]).toHaveLength(3);
    expect(started.hands.slice(1)).toEqual([null, null, null]);
    expect(updates[0]!.view.hands[1]).toBeNull();
  });

  it('ignores illegal human actions without throwing or changing the view', () => {
    const t = new LocalTransport({ seed: 1, botDelayMs: 0 });
    const updates: Update[] = [];
    t.onUpdate((u) => updates.push(u));
    t.start();
    const before = JSON.stringify(updates[0]!.view);
    // a rank that is not in the 24-card deck can never be in anybody's hand
    const bogus = { type: 'play', seat: 0, card: { rank: '4', suit: 'clubs' } } as unknown as Parameters<typeof t.send>[0];
    const bogusBet = { type: 'respondBet', seat: 0, response: 'accept' } as const;
    expect(() => t.send(bogus)).not.toThrow();
    expect(() => t.send(bogusBet)).not.toThrow();
    expect(updates).toHaveLength(1);
    expect(JSON.stringify(updates[0]!.view)).toBe(before);
  });

  it('send resolves {ok:false, reason:"ação ilegal"} for an illegal action and {ok:true} for a legal one', async () => {
    const t = new LocalTransport({ seed: 1, botDelayMs: 0 });
    const updates: Update[] = [];
    t.onUpdate((u) => updates.push(u));
    t.start();
    const bogusBet = { type: 'respondBet', seat: 0, response: 'accept' } as const;
    await expect(t.send(bogusBet)).resolves.toEqual({ ok: false, reason: 'ação ilegal' });
    await expect(t.send({ type: 'nextHand' })).resolves.toEqual({ ok: false, reason: 'ação ilegal' });
    expect(updates).toHaveLength(1);
    const play = updates[0]!.view.legal.find((a) => a.type === 'play')!;
    // a structurally equal copy (different key order) is still legal
    const copy = JSON.parse(JSON.stringify({ card: (play as { card: unknown }).card, seat: 0, type: 'play' }));
    await expect(t.send(copy)).resolves.toEqual({ ok: true });
    expect(updates).toHaveLength(2);
  });

  it('send after stop() resolves ok:false', async () => {
    const t = new LocalTransport({ seed: 1, botDelayMs: 0 });
    let view: PlayerView | null = null;
    t.onUpdate((u) => (view = u.view));
    t.start();
    t.stop();
    const play = (view as unknown as PlayerView).legal.find((a) => a.type === 'play')!;
    await expect(t.send(play)).resolves.toMatchObject({ ok: false });
  });

  it('plays a whole match to matchOver with the human taking the first legal action', () => {
    const t = new LocalTransport({ seed: 7, botDelayMs: 0, nextHandDelayMs: 0 });
    let last: PlayerView | null = null;
    t.onUpdate((u) => {
      last = u.view;
    });
    t.start();
    for (let i = 0; i < 5000 && last !== null; i++) {
      const view: PlayerView = last;
      if (view.phase === 'matchOver') break;
      const action = nonFoldAction(view);
      if (action) t.send(action);
      else vi.runOnlyPendingTimers();
    }
    const view = last as PlayerView | null;
    expect(view?.phase).toBe('matchOver');
    expect(view?.winner === 0 || view?.winner === 1).toBe(true);
  });

  it('handles an 11x11 iron hand using playBlind', () => {
    const t = new LocalTransport({ seed: 3, botDelayMs: 0, nextHandDelayMs: 0, initialScores: [11, 11] });
    let last: PlayerView | null = null;
    t.onUpdate((u) => {
      last = u.view;
    });
    t.start();
    expect((last as unknown as PlayerView).special).toBe('iron');
    for (let i = 0; i < 100 && (last as unknown as PlayerView).phase !== 'matchOver'; i++) {
      const view = last as unknown as PlayerView;
      const action = nonFoldAction(view);
      if (action) t.send(action);
      else vi.runOnlyPendingTimers();
    }
    expect((last as unknown as PlayerView).phase).toBe('matchOver');
  });

  it('a throwing listener neither stalls the match nor stops later listeners', () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const t = new LocalTransport({ seed: 7, botDelayMs: 0, nextHandDelayMs: 0 });
    let last: PlayerView | null = null;
    t.onUpdate(() => {
      throw new Error('listener boom');
    });
    t.onUpdate((u) => {
      last = u.view;
    });
    expect(() => t.start()).not.toThrow();
    for (let i = 0; i < 5000 && last !== null; i++) {
      const view: PlayerView = last;
      if (view.phase === 'matchOver') break;
      const action = nonFoldAction(view);
      if (action) expect(() => t.send(action)).not.toThrow();
      else expect(() => vi.runOnlyPendingTimers()).not.toThrow();
    }
    expect((last as PlayerView | null)?.phase).toBe('matchOver');
    expect(err).toHaveBeenCalled();
  });

  it('stop() ends delivery and cancels pending bot timers', () => {
    const t = new LocalTransport({ seed: 1, botDelayMs: 100, nextHandDelayMs: 100 });
    const updates: Update[] = [];
    t.onUpdate((u) => updates.push(u));
    t.start();
    // Make seat 0 play so a bot timer is pending.
    const play = updates[0]!.view.legal.find((a) => a.type === 'play');
    if (play) t.send(play);
    const delivered = updates.length;
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    t.stop();
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(10000);
    if (play) t.send(play);
    expect(updates).toHaveLength(delivered);
  });

  it('a human who folds is a spectator: bots finish the hand, the next one is dealt, and no card of theirs leaks', () => {
    const t = new LocalTransport({ seed: 5, botDelayMs: 0, nextHandDelayMs: 0 });
    const updates: Update[] = [];
    t.onUpdate((u) => updates.push(u));
    t.start();
    const own = updates[0]!.view.hands[0]!;
    const fold = updates[0]!.view.legal.find((a) => a.type === 'fold');
    expect(fold).toEqual({ type: 'fold', seat: 0 });
    t.send(fold!);
    expect(updates[1]!.events).toEqual([{ type: 'folded', seat: 0 }]);
    expect(updates[1]!.view.legal).toEqual([]);
    expect(updates[1]!.view.hands[0]).toEqual([]);
    expect(updates[1]!.view.handSizes[0]).toBe(0);
    vi.runAllTimers();
    const ended = updates.findIndex((u) => u.events.some((e) => e.type === 'handEnded'));
    expect(ended).toBeGreaterThan(0);
    const second = updates.find((u, i) => i > ended && u.events.some((e) => e.type === 'handStarted'));
    expect(second).toBeDefined();
    const dump = JSON.stringify(updates.slice(1, ended + 1));
    for (const card of own) {
      // the discarded cards appear nowhere in what the viewer is shown after folding (the cards are theirs, now gone)
      expect(dump.includes(JSON.stringify(card))).toBe(false);
    }
  });

  it('a human who folds on every hand still reaches matchOver; bots answer bets in their place', () => {
    const t = new LocalTransport({ seed: 9, botDelayMs: 0, nextHandDelayMs: 0 });
    let last: PlayerView | null = null;
    t.onUpdate((u) => {
      last = u.view;
    });
    t.start();
    for (let i = 0; i < 5000 && (last as unknown as PlayerView).phase !== 'matchOver'; i++) {
      const view = last as unknown as PlayerView;
      const fold = view.legal.find((a) => a.type === 'fold');
      if (fold) t.send(fold);
      else vi.runOnlyPendingTimers();
    }
    expect((last as unknown as PlayerView).phase).toBe('matchOver');
    expect(console.error).not.toHaveBeenCalled();
  });
});

describe('LocalTransport.partnerManilhas', () => {
  /** The partner's (seat 2) manilha suits in the first hand dealt for `seed`, read straight from the engine. */
  const firstHandPartnerManilhas = (seed: number, initialScores?: [number, number]): Suit[] => {
    const hand = createMatch({ seed, initialScores }).state.hand!;
    return manilhaSuitsIn(hand.hands[2]!, hand.vira);
  };
  /** The first seed (bounded search) whose first hand matches `wanted`. */
  const findSeed = (wanted: (seed: number) => boolean): number => {
    for (let seed = 1; seed < 500; seed++) if (wanted(seed)) return seed;
    throw new Error('no seed found');
  };
  /** A seed whose first hand gives the partner at least one manilha (so the check cannot pass with `[]`). */
  const seedWithPartnerManilha = (initialScores?: [number, number]): number =>
    findSeed((seed) => firstHandPartnerManilhas(seed, initialScores).length > 0);

  it("returns the suits of the partner's manilhas in the current hand", () => {
    const seed = seedWithPartnerManilha();
    const expected = firstHandPartnerManilhas(seed);
    const t = new LocalTransport({ seed, botDelayMs: 0 });
    t.start();
    expect(t.partnerManilhas()).toEqual(expected);
  });

  it('is [] for a hand where the partner holds no manilha', () => {
    const seed = findSeed((s) => firstHandPartnerManilhas(s).length === 0);
    const t = new LocalTransport({ seed, botDelayMs: 0 });
    t.start();
    expect(t.partnerManilhas()).toEqual([]);
  });

  it('also on a mão de onze (the hand is being decided or played)', () => {
    const seed = seedWithPartnerManilha([11, 5]);
    const t = new LocalTransport({ seed, botDelayMs: 0, initialScores: [11, 5] });
    t.start();
    expect(t.partnerManilhas()).toEqual(firstHandPartnerManilhas(seed, [11, 5]));
  });

  it('is [] on a mão de ferro (11 x 11)', () => {
    const seed = seedWithPartnerManilha([11, 11]);
    const t = new LocalTransport({ seed, botDelayMs: 0, initialScores: [11, 11] });
    t.start();
    expect(t.partnerManilhas()).toEqual([]);
  });

  it('is [] before start(), once the hand is over, and after stop()', () => {
    const seed = seedWithPartnerManilha();
    const t = new LocalTransport({ seed, botDelayMs: 0, nextHandDelayMs: 60_000 });
    let last: PlayerView | null = null;
    t.onUpdate((u) => {
      last = u.view;
    });
    expect(t.partnerManilhas()).toEqual([]);
    t.start();
    expect(t.partnerManilhas().length).toBeGreaterThan(0);
    for (let i = 0; i < 500 && last !== null && (last as PlayerView).phase !== 'handOver'; i++) {
      const view: PlayerView = last;
      const action = view.legal.find((a) => a.type === 'play') ?? nonFoldAction(view);
      if (action) t.send(action);
      else vi.advanceTimersByTime(1);
    }
    expect((last as PlayerView | null)?.phase).toBe('handOver');
    expect(t.partnerManilhas()).toEqual([]);
    t.stop();
    expect(t.partnerManilhas()).toEqual([]);
  });
});
