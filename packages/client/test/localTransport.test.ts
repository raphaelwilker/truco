import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GameEvent, PlayerView } from '@truco/engine';
import { LocalTransport } from '../src/localTransport';

type Update = { view: PlayerView; events: GameEvent[] };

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
      const action = view.legal.find((a) => a.type !== 'nextHand');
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
      const action = view.legal.find((a) => a.type !== 'nextHand');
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
      const action = view.legal.find((a) => a.type !== 'nextHand');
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
});
